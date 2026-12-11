import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import {
  AuthorizationType,
  Definition,
  GraphqlApi,
  IntrospectionConfig,
  UserPoolDefaultAction,
} from 'aws-cdk-lib/aws-appsync';
import type { IUserPool, IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import { AttributeType, BillingMode, StreamViewType, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import { authDomain } from './auth-stack';
import type { Stage } from './github-deploy-stack';

const repoPath = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/**
 * SSM parameter holding the settings the web app needs. None are secret. The web stack is in
 * another region, so it reads them from here.
 */
export const WEB_CONFIG_PARAMETER = '/lists/web-settings';

/** SSM parameter holding the API's host, for the web app's content security policy. */
export const API_HOST_PARAMETER = '/lists/api-host';

/** Every field api/src/graphql/handler.ts answers. */
const FIELDS = [
  ['Query', 'me'],
  ['Query', 'lists'],
  ['Mutation', 'updateDisplayName'],
  ['Mutation', 'createList'],
  ['Mutation', 'renameList'],
  ['Mutation', 'setListIcon'],
  ['Mutation', 'deleteList'],
  ['Query', 'items'],
  ['Mutation', 'addItem'],
  ['Mutation', 'editItem'],
  ['Mutation', 'deleteItem'],
  ['Mutation', 'clearChecked'],
] as const;

export interface ApiStackProps extends StackProps {
  stage: Stage;
  userPool: IUserPool;
  userPoolClient: IUserPoolClient;
}

/**
 * The GraphQL API and the table behind it. Only people signed in through the user pool get in,
 * and one function answers every field, so the rules in shared/ are used as they are.
 */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { stage, userPool, userPoolClient } = props;
    const isProd = stage === 'prod';

    // docs/data-model.md explains what is in it.
    const table = new Table(this, 'Table', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      stream: StreamViewType.NEW_AND_OLD_IMAGES,
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    table.addGlobalSecondaryIndex({
      indexName: 'gsi1',
      partitionKey: { name: 'gsi1pk', type: AttributeType.STRING },
      sortKey: { name: 'gsi1sk', type: AttributeType.STRING },
    });

    const resolver = new NodejsFunction(this, 'Resolver', {
      entry: repoPath('api/src/graphql/handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      // As long as AppSync waits. Only deleting a big list needs more than a moment.
      timeout: Duration.seconds(30),
      bundling: { minify: true, sourceMap: true },
      environment: { TABLE_NAME: table.tableName },
    });
    table.grant(
      resolver,
      'dynamodb:BatchGetItem',
      'dynamodb:BatchWriteItem',
      'dynamodb:DeleteItem',
      'dynamodb:GetItem',
      'dynamodb:PutItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
    );

    const api = new GraphqlApi(this, 'GraphqlApi', {
      name: `lists-${stage}`,
      definition: Definition.fromFile(repoPath('api/schema.graphql')),
      authorizationConfig: {
        defaultAuthorization: {
          authorizationType: AuthorizationType.USER_POOL,
          userPoolConfig: { userPool, defaultAction: UserPoolDefaultAction.ALLOW },
        },
      },
      introspectionConfig: IntrospectionConfig.DISABLED,
      queryDepthLimit: 5,
    });
    const source = api.addLambdaDataSource('ResolverSource', resolver);
    for (const [typeName, fieldName] of FIELDS)
      source.createResolver(`${typeName}${fieldName}`, { typeName, fieldName });

    new StringParameter(this, 'WebConfig', {
      parameterName: WEB_CONFIG_PARAMETER,
      stringValue: JSON.stringify({
        userPoolId: userPool.userPoolId,
        userPoolClientId: userPoolClient.userPoolClientId,
        authDomain: authDomain(stage, this.region),
        graphqlUrl: api.graphqlUrl,
      }),
    });

    new StringParameter(this, 'ApiHost', {
      parameterName: API_HOST_PARAMETER,
      stringValue: Fn.select(2, Fn.split('/', api.graphqlUrl)),
    });

    new CfnOutput(this, 'GraphqlUrl', { value: api.graphqlUrl });
  }
}
