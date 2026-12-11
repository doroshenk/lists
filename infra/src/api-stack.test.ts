import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiStack } from './api-stack';
import { AuthStack } from './auth-stack';

const synth = (stage: 'dev' | 'prod') => {
  const app = new App();
  const env = { account: '111111111111', region: 'us-east-2' };
  const { userPool } = new AuthStack(app, `Lists-${stage}-Auth`, { stage, env });
  return Template.fromStack(new ApiStack(app, `Lists-${stage}-Api`, { stage, env, userPool }));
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

  it('lets in only people signed in through the user pool', () => {
    built.hasResourceProperties('AWS::AppSync::GraphQLApi', {
      AuthenticationType: 'AMAZON_COGNITO_USER_POOLS',
      UserPoolConfig: Match.objectLike({ DefaultAction: 'ALLOW' }),
      AdditionalAuthenticationProviders: Match.absent(),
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
    ['Mutation', 'updateDisplayName'],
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

  it('lets the function do only what it needs, on that table', () => {
    const statements = Object.values(built.findResources('AWS::IAM::Policy'))
      .flatMap(
        (p) =>
          (p as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
            .PolicyDocument.Statement,
      )
      .filter((s) => JSON.stringify(s.Action).includes('dynamodb:'));

    expect(statements).toHaveLength(1);
    expect(statements[0]?.Action).toEqual(['dynamodb:GetItem', 'dynamodb:UpdateItem']);
    expect(statements[0]?.Resource).toEqual([
      { 'Fn::GetAtt': [expect.stringMatching(/^Table/), 'Arn'] },
    ]);
  });

  it('tells the function which table to use', () => {
    built.hasResourceProperties('AWS::Lambda::Function', {
      Architectures: ['arm64'],
      Environment: {
        Variables: Match.objectLike({ TABLE_NAME: { Ref: Match.stringLikeRegexp('^Table') } }),
      },
    });
  });

  it('reports the API address, for the web app', () => {
    built.hasOutput('GraphqlUrl', { Value: Match.anyValue() });
  });
});

describe('ApiStack table lifetime', () => {
  it('never loses the prod table, even if the stack is deleted', () => {
    const prod = synth('prod');

    prod.hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Retain' });
    prod.hasResourceProperties('AWS::DynamoDB::Table', { DeletionProtectionEnabled: true });
  }, 120_000);

  it('deletes the dev table with its stack', () => {
    synth('dev').hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Delete' });
  }, 120_000);
});
