import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import {
  AuthorizationType,
  Definition,
  GraphqlApi,
  IntrospectionConfig,
  UserPoolDefaultAction,
} from 'aws-cdk-lib/aws-appsync';
import type { IUserPool } from 'aws-cdk-lib/aws-cognito';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';
import type { Stage } from './github-deploy-stack';

const repoPath = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/** Every field api/src/graphql/handler.ts answers. */
const FIELDS = [
  ['Query', 'me'],
  ['Mutation', 'updateDisplayName'],
] as const;

export interface ApiStackProps extends StackProps {
  stage: Stage;
  userPool: IUserPool;
}

/**
 * The GraphQL API and the table behind it. Only people signed in through the user pool get in,
 * and one function answers every field, so the rules in shared/ are used as they are.
 */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { stage, userPool } = props;
    const isProd = stage === 'prod';

    const table = new Table(this, 'Table', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    const resolver = new NodejsFunction(this, 'Resolver', {
      entry: repoPath('api/src/graphql/handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(10),
      bundling: { minify: true, sourceMap: true },
      environment: { TABLE_NAME: table.tableName },
    });
    table.grant(resolver, 'dynamodb:GetItem', 'dynamodb:UpdateItem');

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

    new CfnOutput(this, 'GraphqlUrl', { value: api.graphqlUrl });
  }
}
