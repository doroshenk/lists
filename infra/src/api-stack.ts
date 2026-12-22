import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import {
  AuthorizationType,
  Code,
  Definition,
  FunctionRuntime,
  GraphqlApi,
  IntrospectionConfig,
  UserPoolDefaultAction,
} from 'aws-cdk-lib/aws-appsync';
import type { IUserPool, IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import {
  AttributeType,
  BillingMode,
  StreamViewType,
  Table,
  type ITable,
} from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement, Role } from 'aws-cdk-lib/aws-iam';
import {
  Architecture,
  FilterCriteria,
  FilterRule,
  Runtime,
  StartingPosition,
} from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource, SqsDlq, SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { ITopic } from 'aws-cdk-lib/aws-sns';
import { Queue } from 'aws-cdk-lib/aws-sqs';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import { addApiAlarms } from './api-alarms';
import { E2E_ROLE_NAME, authDomain } from './auth-stack';
import type { Stage } from './github-deploy-stack';
import { PHOTO_PREFIXES } from './photos-stack';
import { PushKeys } from './push-keys';

const repoPath = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/**
 * SSM parameter holding the settings the web app needs. None are secret. The web stack is in
 * another region, so it reads them from here.
 */
export const WEB_CONFIG_PARAMETER = '/lists/web-settings';

/** SSM parameter holding the API's host, for the web app's content security policy. */
export const API_HOST_PARAMETER = '/lists/api-host';

/** SSM parameter holding the table's name, for the nightly tests. Dev only. */
export const TABLE_NAME_PARAMETER = '/lists/table-name';

/** SSM parameter holding the name of the publisher's log group, for the same. Dev only. */
export const PUBLISHER_LOGS_PARAMETER = '/lists/publisher-logs';

/** The list those tests share with a test user. e2e/src/dev/test-member.ts has it too. */
export const E2E_LIST_ID = '00000000-0000-4000-8000-000000000e2e';

/** Every field api/src/graphql/handler.ts answers, but for listChanged, which has more to do. */
const FIELDS = [
  ['Query', 'me'],
  ['Query', 'lists'],
  ['Mutation', 'updateDisplayName'],
  ['Mutation', 'createList'],
  ['Mutation', 'renameList'],
  ['Mutation', 'setListIcon'],
  ['Mutation', 'setListTheme'],
  ['Mutation', 'setListMuted'],
  ['Mutation', 'deleteAccount'],
  ['Mutation', 'reportError'],
  ['Mutation', 'deleteList'],
  ['Query', 'items'],
  ['Mutation', 'addItem'],
  ['Mutation', 'editItem'],
  ['Mutation', 'deleteItem'],
  ['Mutation', 'clearChecked'],
  ['Query', 'invites'],
  ['Mutation', 'createInvite'],
  ['Mutation', 'revokeInvite'],
  ['Query', 'invite'],
  ['Mutation', 'acceptInvite'],
  ['Mutation', 'declineInvite'],
  ['Mutation', 'removeMember'],
  ['Mutation', 'leaveList'],
  ['Mutation', 'transferOwnership'],
  ['Mutation', 'startPhotoUpload'],
  ['Mutation', 'setItemPhoto'],
  ['Query', 'photoUrls'],
  ['Query', 'pushKey'],
  ['Mutation', 'savePushSubscription'],
  ['Mutation', 'removePushSubscription'],
  ['Subscription', 'myListsChanged'],
  ['Query', 'adminPeople'],
  ['Query', 'adminPhotos'],
  ['Query', 'adminLog'],
  ['Mutation', 'adminBlock'],
  ['Mutation', 'adminUnblock'],
  ['Mutation', 'adminDelete'],
] as const;

/** What api/src/live tells subscribers through. */
const PUBLISHING = ['publishListChange', 'publishMyListsChange'] as const;

export interface ApiStackProps extends StackProps {
  stage: Stage;
  userPool: IUserPool;
  userPoolClient: IUserPoolClient;
  /** How many codes each person has asked for, which the admin panel shows. */
  signIns: ITable;
  /** Where photos are kept. */
  photos: IBucket;
  /** Where alarms email John. */
  alerts: ITopic;
  /** How many resolvers may run at once, if the account has room to set that aside. */
  resolverConcurrency?: number | undefined;
}

/**
 * The GraphQL API and the table behind it. Only people signed in through the user pool get in,
 * and one function answers every field, so the rules in shared/ are used as they are.
 */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { stage, userPool, userPoolClient, signIns, photos, alerts, resolverConcurrency } = props;
    const isProd = stage === 'prod';

    // docs/data-model.md explains what is in it.
    const table = new Table(this, 'Table', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      stream: StreamViewType.NEW_AND_OLD_IMAGES,
      deletionProtection: isProd,
      pointInTimeRecoverySpecification: isProd
        ? { pointInTimeRecoveryEnabled: true, recoveryPeriodInDays: 35 }
        : { pointInTimeRecoveryEnabled: false },
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    table.addGlobalSecondaryIndex({
      indexName: 'gsi1',
      partitionKey: { name: 'gsi1pk', type: AttributeType.STRING },
      sortKey: { name: 'gsi1sk', type: AttributeType.STRING },
    });

    const pushKeys = new PushKeys(this, 'PushKeys', { isProd });

    const pushFailures = new Queue(this, 'PushFailures', {
      retentionPeriod: Duration.days(14),
      enforceSSL: true,
    });
    // Each message is something to tell people; api/src/push/messages.ts has them.
    const pushQueue = new Queue(this, 'PushQueue', {
      enforceSSL: true,
      visibilityTimeout: Duration.minutes(3),
      deadLetterQueue: { maxReceiveCount: 3, queue: pushFailures },
    });
    const sender = new NodejsFunction(this, 'PushSender', {
      entry: repoPath('api/src/push/sender-handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(30),
      bundling: { minify: true, sourceMap: true },
      environment: { TABLE_NAME: table.tableName, SECRET_ID: pushKeys.secret.secretArn },
    });
    table.grant(
      sender,
      'dynamodb:BatchGetItem',
      'dynamodb:BatchWriteItem',
      'dynamodb:DeleteItem',
      'dynamodb:GetItem',
      'dynamodb:Query',
    );
    pushKeys.secret.grantRead(sender);
    sender.addEventSource(new SqsEventSource(pushQueue, { batchSize: 1, maxConcurrency: 2 }));

    // Its own, so alarms can count what it writes.
    const resolverLogs = new LogGroup(this, 'ResolverLogs', {
      retention: RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const resolver = new NodejsFunction(this, 'Resolver', {
      logGroup: resolverLogs,
      reservedConcurrentExecutions: resolverConcurrency,
      entry: repoPath('api/src/graphql/handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      // As long as AppSync waits. Only deleting a big list needs more than a moment.
      timeout: Duration.seconds(30),
      bundling: { minify: true, sourceMap: true },
      environment: {
        TABLE_NAME: table.tableName,
        PHOTO_BUCKET: photos.bucketName,
        PUSH_KEY: pushKeys.publicKey,
        PUSH_QUEUE_URL: pushQueue.queueUrl,
        USER_POOL_ID: userPool.userPoolId,
        SIGN_INS_TABLE: signIns.tableName,
      },
    });
    table.grant(
      resolver,
      'dynamodb:BatchGetItem',
      'dynamodb:BatchWriteItem',
      'dynamodb:ConditionCheckItem',
      'dynamodb:DeleteItem',
      'dynamodb:GetItem',
      'dynamodb:PutItem',
      'dynamodb:Query',
      // Only the admin panel reads the whole table.
      'dynamodb:Scan',
      'dynamodb:UpdateItem',
    );
    // The admin panel reads it; deleting an account forgets that person's rows.
    signIns.grant(resolver, 'dynamodb:Scan', 'dynamodb:Query', 'dynamodb:DeleteItem');

    pushQueue.grantSendMessages(resolver);
    // When people delete their accounts, and for the admin panel's list of people and blocking.
    userPool.grant(
      resolver,
      'cognito-idp:AdminDeleteUser',
      'cognito-idp:ListUsers',
      'cognito-idp:AdminDisableUser',
      'cognito-idp:AdminEnableUser',
      'cognito-idp:AdminUserGlobalSignOut',
    );
    const inBucket = Object.values(PHOTO_PREFIXES).map((name) => photos.arnForObjects(`${name}*`));
    for (const statement of [
      { actions: ['s3:PutObject', 's3:DeleteObject'], resources: inBucket },
      { actions: ['s3:GetObject'], resources: inBucket },
      // Without this, S3 says "denied" when a photo is not there.
      { actions: ['s3:ListBucket'], resources: [photos.bucketArn] },
    ])
      resolver.addToRolePolicy(new PolicyStatement(statement));

    const cleaner = new NodejsFunction(this, 'PhotoCleaner', {
      entry: repoPath('api/src/photos/handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(30),
      bundling: { minify: true, sourceMap: true },
      environment: { PHOTO_BUCKET: photos.bucketName },
    });
    cleaner.addToRolePolicy(
      new PolicyStatement({
        actions: ['s3:DeleteObject'],
        resources: [photos.arnForObjects(`${PHOTO_PREFIXES.photos}*`)],
      }),
    );
    // Says which changes to the table it failed on, for a fortnight.
    const failures = new Queue(this, 'PhotoCleanerFailures', {
      retentionPeriod: Duration.days(14),
      enforceSSL: true,
    });
    cleaner.addEventSource(
      new DynamoEventSource(table, {
        startingPosition: StartingPosition.LATEST,
        // Only items that have, or had, a photo.
        filters: [
          FilterCriteria.filter({
            dynamodb: {
              OldImage: { fields: { M: { photo: { M: { value: { S: FilterRule.exists() } } } } } },
            },
          }),
        ],
        bisectBatchOnError: true,
        retryAttempts: 10,
        onFailure: new SqsDlq(failures),
      }),
    );

    const api = new GraphqlApi(this, 'GraphqlApi', {
      name: `lists-${stage}`,
      definition: Definition.fromFile(repoPath('api/schema.graphql')),
      authorizationConfig: {
        defaultAuthorization: {
          authorizationType: AuthorizationType.USER_POOL,
          userPoolConfig: { userPool, defaultAction: UserPoolDefaultAction.ALLOW },
        },
        // Only for what the schema marks @aws_iam.
        additionalAuthorizationModes: [{ authorizationType: AuthorizationType.IAM }],
      },
      introspectionConfig: IntrospectionConfig.DISABLED,
      queryDepthLimit: 5,
      // Only top-level fields have resolvers, so the app never needs more than a few.
      resolverCountLimit: 10,
    });
    const source = api.addLambdaDataSource('ResolverSource', resolver);
    for (const [typeName, fieldName] of FIELDS)
      source.createResolver(`${typeName}${fieldName}`, { typeName, fieldName });

    // The function checks that they are on the list. If they are taken off it later, the second
    // resolver below ends the subscription.
    source.createResolver('SubscriptionlistChanged', {
      typeName: 'Subscription',
      fieldName: 'listChanged',
      runtime: FunctionRuntime.JS_1_0_0,
      code: Code.fromInline(`
        import { extensions, util } from '@aws-appsync/utils';
        export function request(ctx) {
          const { info, args, identity } = ctx;
          return {
            operation: 'Invoke',
            payload: {
              info: { parentTypeName: info.parentTypeName, fieldName: info.fieldName },
              arguments: args,
              identity,
            },
          };
        }
        export function response(ctx) {
          if (ctx.error) util.error(ctx.error.message, ctx.error.type);
          const list = { listId: { eq: ctx.args.listId } };
          extensions.setSubscriptionFilter(util.transform.toSubscriptionFilter(list));
          const who = { listId: { eq: ctx.args.listId }, userId: { eq: ctx.identity.sub } };
          extensions.setSubscriptionInvalidationFilter(util.transform.toSubscriptionFilter(who));
          return null;
        }
      `),
    });

    // Passing something on to subscribers needs nothing but the thing itself.
    const publishing = api.addNoneDataSource('PublishSource');
    for (const fieldName of PUBLISHING)
      publishing.createResolver(`Mutation${fieldName}`, {
        typeName: 'Mutation',
        fieldName,
        runtime: FunctionRuntime.JS_1_0_0,
        code: Code.fromInline(`
          export function request(ctx) { return { payload: ctx.args }; }
          export function response(ctx) { return ctx.result; }
        `),
      });
    publishing.createResolver('MutationpublishRemoval', {
      typeName: 'Mutation',
      fieldName: 'publishRemoval',
      runtime: FunctionRuntime.JS_1_0_0,
      code: Code.fromInline(`
        import { extensions } from '@aws-appsync/utils';
        export function request(ctx) { return { payload: ctx.args }; }
        export function response(ctx) {
          const { listId, userId } = ctx.args;
          extensions.invalidateSubscriptions({
            subscriptionField: 'listChanged',
            payload: { listId, userId },
          });
          return ctx.result;
        }
      `),
    });
    const publisherLogs = new LogGroup(this, 'PublisherLogs', {
      retention: RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const publisher = new NodejsFunction(this, 'Publisher', {
      entry: repoPath('api/src/live/handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      bundling: { minify: true, sourceMap: true },
      environment: { GRAPHQL_URL: api.graphqlUrl },
      logGroup: publisherLogs,
    });
    publisher.addEventSource(
      new DynamoEventSource(table, {
        startingPosition: StartingPosition.LATEST,
        // The app catches up whenever it loads a list, so old news is not worth telling.
        maxRecordAge: Duration.minutes(1),
        retryAttempts: 3,
      }),
    );
    api.grantMutation(publisher, ...PUBLISHING, 'publishRemoval');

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

    // The nightly tests need a list with a member who is not its owner. They put that one row in
    // the table themselves, and can write to no other list.
    if (!isProd) {
      const tableName = new StringParameter(this, 'TableName', {
        parameterName: TABLE_NAME_PARAMETER,
        stringValue: table.tableName,
      });
      const logsName = new StringParameter(this, 'PublisherLogsName', {
        parameterName: PUBLISHER_LOGS_PARAMETER,
        stringValue: publisherLogs.logGroupName,
      });
      const role = Role.fromRoleName(this, 'E2eRole', E2E_ROLE_NAME);
      role.addToPrincipalPolicy(
        new PolicyStatement({
          actions: ['ssm:GetParameter'],
          resources: [tableName.parameterArn, logsName.parameterArn],
        }),
      );
      role.addToPrincipalPolicy(
        new PolicyStatement({
          actions: ['dynamodb:PutItem'],
          resources: [table.tableArn],
          conditions: {
            'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': [`LIST#${E2E_LIST_ID}`] },
            // Without this, a request that named no keys would get through.
            Null: { 'dynamodb:LeadingKeys': 'false' },
          },
        }),
      );
      // If nothing says that a list changed, they say why.
      role.addToPrincipalPolicy(
        new PolicyStatement({
          actions: ['logs:FilterLogEvents'],
          resources: [publisherLogs.logGroupArn],
        }),
      );
    }

    addApiAlarms(this, {
      stage,
      alerts,
      api,
      resolverLogs,
      workers: [publisher, cleaner, sender],
      deadLetters: [failures, pushFailures],
    });

    new CfnOutput(this, 'GraphqlUrl', { value: api.graphqlUrl });
  }
}
