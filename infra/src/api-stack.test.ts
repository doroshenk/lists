import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  API_HOST_PARAMETER,
  ApiStack,
  E2E_LIST_ID,
  TABLE_NAME_PARAMETER,
  WEB_CONFIG_PARAMETER,
} from './api-stack';
import { AuthStack, authDomain } from './auth-stack';
import { MonitoringStack } from './monitoring-stack';
import { PhotosStack } from './photos-stack';

const synth = (stage: 'dev' | 'prod') => {
  const app = new App();
  const env = { account: '111111111111', region: 'us-east-2' };
  const { alerts } = new MonitoringStack(app, `Lists-${stage}-Monitoring`, { stage, env });
  const { userPool, userPoolClient, signIns } = new AuthStack(app, `Lists-${stage}-Auth`, {
    ...{ stage, env, alerts },
  });
  const { bucket: photos } = new PhotosStack(app, `Lists-${stage}-Photos`, { stage, env });
  return Template.fromStack(
    new ApiStack(app, `Lists-${stage}-Api`, {
      stage,
      env,
      userPool,
      userPoolClient,
      signIns,
      photos,
      alerts,
    }),
  );
};

interface Statement {
  Action: string | string[];
  Resource: unknown;
}

describe.each(['dev', 'prod'] as const)('ApiStack (%s)', (stage) => {
  let built: Template;
  beforeAll(() => {
    built = synth(stage);
  }, 120_000);

  it('lets in only people signed in through the user pool, and its own functions', () => {
    built.hasResourceProperties('AWS::AppSync::GraphQLApi', {
      AuthenticationType: 'AMAZON_COGNITO_USER_POOLS',
      UserPoolConfig: Match.objectLike({ DefaultAction: 'ALLOW' }),
      AdditionalAuthenticationProviders: [{ AuthenticationType: 'AWS_IAM' }],
    });
    built.resourceCountIs('AWS::AppSync::ApiKey', 0);
  });

  it('does not describe itself, or answer deeply nested questions', () => {
    built.hasResourceProperties('AWS::AppSync::GraphQLApi', {
      IntrospectionConfig: 'DISABLED',
      QueryDepthLimit: 5,
    });
  });

  it.each([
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
    ['Subscription', 'listChanged'],
    ['Subscription', 'myListsChanged'],
    ['Query', 'adminPeople'],
    ['Query', 'adminPhotos'],
    ['Query', 'adminLog'],
    ['Mutation', 'adminBlock'],
    ['Mutation', 'adminUnblock'],
    ['Mutation', 'adminDelete'],
  ])('answers %s.%s', (TypeName, FieldName) => {
    built.hasResourceProperties('AWS::AppSync::Resolver', { TypeName, FieldName });
    built.hasResourceProperties('AWS::AppSync::GraphQLSchema', {
      Definition: Match.stringLikeRegexp(`type ${TypeName} \\{[^}]*${FieldName}`),
    });
  });

  it('keeps everything in one pay-per-use table', () => {
    built.resourceCountIs('AWS::DynamoDB::Table', 1);
    built.hasResourceProperties('AWS::DynamoDB::Table', {
      BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
    });
  });

  it('can be looked up the other way round, for the lists a person is on', () => {
    built.hasResourceProperties('AWS::DynamoDB::Table', {
      GlobalSecondaryIndexes: [
        {
          IndexName: 'gsi1',
          KeySchema: [
            { AttributeName: 'gsi1pk', KeyType: 'HASH' },
            { AttributeName: 'gsi1sk', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ],
    });
  });

  it('deletes rows whose time is up, such as items checked off two days ago', () => {
    built.hasResourceProperties('AWS::DynamoDB::Table', {
      TimeToLiveSpecification: { AttributeName: 'expiresAt', Enabled: true },
    });
  });

  it('streams what each row was and became, so photos can be cleaned up after it', () => {
    built.hasResourceProperties('AWS::DynamoDB::Table', {
      StreamSpecification: { StreamViewType: 'NEW_AND_OLD_IMAGES' },
    });
  });

  it('lets the function list, block and delete people, and nothing else to do with signing in', () => {
    const actions = Object.values(built.findResources('AWS::IAM::Policy')).flatMap(
      (p) => JSON.stringify(p).match(/cognito-idp:\w+/g) ?? [],
    );

    expect(actions.sort()).toEqual(
      [
        'AdminDeleteUser',
        'AdminDisableUser',
        'AdminEnableUser',
        'AdminUserGlobalSignOut',
        'ListUsers',
      ].map((action) => `cognito-idp:${action}`),
    );
  });

  it('lets the function do only what it needs, on that table', () => {
    const statements = Object.entries(built.findResources('AWS::IAM::Policy'))
      .filter(([id]) => id.startsWith('Resolver'))
      .map(([, policy]) => policy as unknown)
      .flatMap(
        (p) =>
          (p as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
            .PolicyDocument.Statement,
      )
      .filter((s) => JSON.stringify(s.Action).includes('dynamodb:'));

    expect(statements).toHaveLength(2);
    expect(statements[0]?.Action).toEqual(
      [
        'BatchGetItem',
        'BatchWriteItem',
        'ConditionCheckItem',
        'DeleteItem',
        'GetItem',
        'PutItem',
        'Query',
        'Scan',
        'UpdateItem',
      ].map((action) => `dynamodb:${action}`),
    );
    const table = { 'Fn::GetAtt': [expect.stringMatching(/^Table/) as unknown, 'Arn'] };
    expect(statements[0]?.Resource).toEqual([table, { 'Fn::Join': ['', [table, '/index/*']] }]);
    // The admin panel reads how many codes people have asked for, and deleting an account forgets
    // that person's; nothing else of sign-ins.
    expect(statements[1]?.Action).toEqual([
      'dynamodb:Scan',
      'dynamodb:Query',
      'dynamodb:DeleteItem',
    ]);
    expect(JSON.stringify(statements[1]?.Resource)).toMatch(/SignIns/);
    built.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectLike({ SIGN_INS_TABLE: Match.anyValue() }) },
    });
  });

  it('lets the function upload, show and delete photos, and tells it where', () => {
    const statements = Object.entries(built.findResources('AWS::IAM::Policy'))
      .filter(([id]) => id.startsWith('Resolver'))
      .flatMap(
        ([, policy]) =>
          (policy as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
            .PolicyDocument.Statement,
      )
      .filter((s) => JSON.stringify(s.Action).includes('s3:'));
    const allowed = statements.map(({ Action, Resource }) => ({
      Action,
      // What comes after the bucket's own name, which is in another stack.
      Resource: JSON.stringify(Resource).match(/\/[a-z]+\/\*/g),
    }));

    expect(allowed).toEqual([
      { Action: ['s3:PutObject', 's3:DeleteObject'], Resource: ['/uploads/*', '/photos/*'] },
      { Action: 's3:GetObject', Resource: ['/uploads/*', '/photos/*'] },
      // Without this, S3 says "denied" when a photo is not there.
      { Action: 's3:ListBucket', Resource: null },
    ]);
    built.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectLike({ PHOTO_BUCKET: Match.anyValue() }) },
    });
  });

  it('takes every kind of request there is in the schema', () => {
    // AppSync ignores a kind of request that `schema` leaves out, without saying so.
    for (const kind of ['query: Query', 'mutation: Mutation', 'subscription: Subscription'])
      built.hasResourceProperties('AWS::AppSync::GraphQLSchema', {
        Definition: Match.stringLikeRegexp(`schema \\{[^}]*${kind}`),
      });
  });

  it('lets only its own function say that a list has changed', () => {
    built.hasResourceProperties('AWS::AppSync::GraphQLSchema', {
      Definition: Match.stringLikeRegexp('publishListChange\\(listId: ID!\\): ListChange @aws_iam'),
    });
    built.hasResourceProperties('AWS::AppSync::GraphQLSchema', {
      Definition: Match.stringLikeRegexp(
        'publishMyListsChange\\(userId: ID!\\): MyListsChange @aws_iam',
      ),
    });
    const allowed = Object.entries(built.findResources('AWS::IAM::Policy'))
      .flatMap(([id, policy]) =>
        (
          policy as { Properties: { PolicyDocument: { Statement: Statement[] } } }
        ).Properties.PolicyDocument.Statement.map((statement) => ({ id, ...statement })),
      )
      .filter(({ Action }) => JSON.stringify(Action).includes('appsync:'));

    expect(allowed).toHaveLength(1);
    expect(allowed[0]?.id).toMatch(/^Publisher/);
    expect(allowed[0]?.Action).toBe('appsync:GraphQL');
    const fields = JSON.stringify(allowed[0]?.Resource).match(/types\/[\w/]+/g);
    expect(fields).toEqual([
      'types/Mutation/fields/publishListChange',
      'types/Mutation/fields/publishMyListsChange',
      'types/Mutation/fields/publishRemoval',
    ]);
  });

  it('tells people only about the list they asked about', () => {
    // AppSync stops matching events to the arguments by itself once a resolver sets a filter.
    built.hasResourceProperties('AWS::AppSync::Resolver', {
      FieldName: 'listChanged',
      Code: Match.stringLikeRegexp(
        'list = \\{ listId: \\{ eq: ctx\\.args\\.listId \\} \\};\\s+extensions\\.setSubscriptionFilter\\(util\\.transform\\.toSubscriptionFilter\\(list\\)\\);',
      ),
    });
  });

  it('ends the subscription of someone who is taken off a list', () => {
    built.hasResourceProperties('AWS::AppSync::Resolver', {
      FieldName: 'listChanged',
      Code: Match.stringLikeRegexp('setSubscriptionInvalidationFilter'),
    });
    built.hasResourceProperties('AWS::AppSync::Resolver', {
      FieldName: 'publishRemoval',
      Code: Match.stringLikeRegexp('invalidateSubscriptions'),
    });
    built.hasResourceProperties('AWS::AppSync::GraphQLSchema', {
      Definition: Match.stringLikeRegexp('publishRemoval\\([^)]*\\): Removal @aws_iam'),
    });
  });

  it("gives that function each change to the table, but not the table's contents", () => {
    built.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      FunctionName: { Ref: Match.stringLikeRegexp('^Publisher') },
      StartingPosition: 'LATEST',
      // Old news is no use: the app catches up when it next loads the list.
      MaximumRecordAgeInSeconds: 60,
    });
    const actions = Object.entries(built.findResources('AWS::IAM::Policy'))
      .filter(([id]) => id.startsWith('Publisher'))
      .map(([, policy]) => JSON.stringify(policy))
      .join();
    expect(actions).toContain('dynamodb:GetRecords');
    expect(actions).not.toMatch(/dynamodb:(GetItem|Query|Scan|PutItem|UpdateItem|DeleteItem)/);
  });

  it('makes the keys push notifications are signed with, and keeps them secret', () => {
    built.resourceCountIs('AWS::SecretsManager::Secret', 1);
    built.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          PUSH_KEY: { 'Fn::GetAtt': [Match.stringLikeRegexp('^PushKeys'), 'publicKey'] },
        }),
      },
    });
    // Only the function that makes them, and the one that signs with them, may read them.
    const allowed = Object.entries(built.findResources('AWS::IAM::Policy'))
      .filter(([, policy]) => JSON.stringify(policy).includes('secretsmanager:'))
      .map(([id]) => id);
    expect(allowed).toEqual([
      expect.stringMatching(/^PushKeysMaker/),
      expect.stringMatching(/^PushSender/),
    ]);
  });

  it('sends push notifications apart from the API, and keeps note of any it could not', () => {
    built.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      FunctionName: { Ref: Match.stringLikeRegexp('^PushSender') },
      EventSourceArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^PushQueue'), 'Arn'] },
      BatchSize: 1,
    });
    built.hasResourceProperties('AWS::SQS::Queue', {
      RedrivePolicy: {
        deadLetterTargetArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^PushFailures'), 'Arn'] },
        maxReceiveCount: 3,
      },
    });
    built.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          PUSH_KEY: Match.anyValue(),
          PUSH_QUEUE_URL: { Ref: Match.stringLikeRegexp('^PushQueue') },
        }),
      },
    });
  });

  it('keeps those keys if the stack is deleted, in prod', () => {
    built.hasResource('AWS::SecretsManager::Secret', {
      DeletionPolicy: stage === 'prod' ? 'Retain' : 'Delete',
    });
  });

  it('gives each item that has a photo and changes to the function that deletes photos', () => {
    built.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      FunctionName: { Ref: Match.stringLikeRegexp('^PhotoCleaner') },
      FilterCriteria: {
        Filters: [
          {
            Pattern: JSON.stringify({
              dynamodb: {
                OldImage: { fields: { M: { photo: { M: { value: { S: [{ exists: true }] } } } } } },
              },
            }),
          },
        ],
      },
    });
  });

  it('keeps note of photos it could not delete', () => {
    built.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      FunctionName: { Ref: Match.stringLikeRegexp('^PhotoCleaner') },
      BisectBatchOnFunctionError: true,
      MaximumRetryAttempts: 10,
      DestinationConfig: {
        OnFailure: {
          Destination: { 'Fn::GetAtt': [Match.stringLikeRegexp('^PhotoCleanerFailures'), 'Arn'] },
        },
      },
    });
    built.hasResourceProperties('AWS::SQS::Queue', { MessageRetentionPeriod: 14 * 24 * 60 * 60 });
  });

  it('lets that function delete photos, and do nothing else with them', () => {
    const actions = Object.entries(built.findResources('AWS::IAM::Policy'))
      .filter(([id]) => id.startsWith('PhotoCleaner'))
      .flatMap(
        ([, policy]) =>
          (policy as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
            .PolicyDocument.Statement,
      )
      .filter(({ Action }) => JSON.stringify(Action).includes('s3:'));

    expect(actions.map(({ Action }) => Action)).toEqual(['s3:DeleteObject']);
    expect(JSON.stringify(actions[0]?.Resource)).toContain('/photos/*');
  });

  it('tells the function which table to use', () => {
    built.hasResourceProperties('AWS::Lambda::Function', {
      Architectures: ['arm64'],
      Environment: {
        Variables: Match.objectLike({ TABLE_NAME: { Ref: Match.stringLikeRegexp('^Table') } }),
      },
    });
  });

  it('writes down the settings the web app needs, for the web stack to publish', () => {
    const parameter = (
      Object.values(built.findResources('AWS::SSM::Parameter')) as {
        Properties: { Name: string; Value: { 'Fn::Join': [string, unknown[]] } };
      }[]
    ).find(({ Properties }) => Properties.Name === WEB_CONFIG_PARAMETER);

    // Put each value CloudFormation fills in later in as text, to read the JSON around them.
    const parts = parameter?.Properties.Value['Fn::Join'][1] ?? [];
    const json = parts.map((p) => (typeof p === 'string' ? p : 'VALUE')).join('');
    expect(JSON.parse(json)).toEqual({
      userPoolId: 'VALUE',
      userPoolClientId: 'VALUE',
      authDomain: authDomain(stage, 'us-east-2'),
      graphqlUrl: 'VALUE',
    });
  });

  it("writes down the API's host, for the web app's content security policy", () => {
    built.hasResourceProperties('AWS::SSM::Parameter', {
      Name: API_HOST_PARAMETER,
      Value: {
        'Fn::Select': [
          2,
          { 'Fn::Split': ['/', { 'Fn::GetAtt': [Match.anyValue(), 'GraphQLUrl'] }] },
        ],
      },
    });
  });

  it('reports the API address', () => {
    built.hasOutput('GraphqlUrl', { Value: Match.anyValue() });
  });
});

describe('what the nightly tests may do with the table', () => {
  const policiesOf = (stage: 'dev' | 'prod') =>
    synth(stage).findResources('AWS::IAM::Policy', { Properties: { Roles: ['lists-e2e'] } });

  it('is to find it, to put someone on their own list, and to ask why nobody was told', () => {
    const policies = Object.values(policiesOf('dev')) as {
      Properties: { PolicyDocument: { Statement: unknown } };
    }[];

    expect(policies).toHaveLength(1);
    expect(policies[0]?.Properties.PolicyDocument.Statement).toEqual([
      {
        Effect: 'Allow',
        Action: 'ssm:GetParameter',
        Resource: ['TableName', 'PublisherLogsName'].map((name) => ({
          'Fn::Join': [
            '',
            [
              'arn:',
              { Ref: 'AWS::Partition' },
              ':ssm:us-east-2:111111111111:parameter',
              { Ref: expect.stringMatching(new RegExp(`^${name}`)) as unknown },
            ],
          ],
        })),
      },
      {
        Effect: 'Allow',
        Action: 'dynamodb:PutItem',
        Resource: { 'Fn::GetAtt': [expect.stringMatching(/^Table/) as unknown, 'Arn'] },
        Condition: {
          'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': [`LIST#${E2E_LIST_ID}`] },
          Null: { 'dynamodb:LeadingKeys': 'false' },
        },
      },
      {
        Effect: 'Allow',
        Action: 'logs:FilterLogEvents',
        Resource: { 'Fn::GetAtt': [expect.stringMatching(/^PublisherLogs/) as unknown, 'Arn'] },
      },
    ]);
  }, 120_000);

  it('tells them its name', () => {
    synth('dev').hasResourceProperties('AWS::SSM::Parameter', {
      Name: TABLE_NAME_PARAMETER,
      Value: { Ref: Match.stringLikeRegexp('^Table') },
    });
  }, 120_000);

  it('is nothing in prod', () => {
    expect(policiesOf('prod')).toEqual({});
  }, 120_000);
});

describe('ApiStack table lifetime', () => {
  it('never loses the prod table, even if the stack is deleted', () => {
    const prod = synth('prod');

    prod.hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Retain' });
    prod.hasResourceProperties('AWS::DynamoDB::Table', { DeletionProtectionEnabled: true });
  }, 120_000);

  it('can put the prod table back to any moment in the last 35 days', () => {
    synth('prod').hasResourceProperties('AWS::DynamoDB::Table', {
      PointInTimeRecoverySpecification: {
        PointInTimeRecoveryEnabled: true,
        RecoveryPeriodInDays: 35,
      },
    });
  }, 120_000);

  it('deletes the dev table with its stack, and keeps no backups of it', () => {
    const dev = synth('dev');

    dev.hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Delete' });
    dev.hasResourceProperties('AWS::DynamoDB::Table', {
      DeletionProtectionEnabled: Match.not(true),
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: false },
    });
  }, 120_000);
});
