import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { GitHubDeployStack } from './github-deploy-stack';

const template = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new GitHubDeployStack(new App(), `Lists-${stage}-GitHubDeploy`, {
      stage,
      env: { account: '111111111111', region: 'us-east-2' },
    }),
  );

describe.each(['dev', 'prod'] as const)('GitHubDeployStack (%s)', (stage) => {
  it('trusts GitHub Actions as an identity provider', () => {
    template(stage).hasResourceProperties('Custom::AWSCDKOpenIdConnectProvider', {
      Url: 'https://token.actions.githubusercontent.com',
      ClientIDList: ['sts.amazonaws.com'],
    });
  });

  it(`lets only this repo's ${stage} environment assume the deploy role`, () => {
    template(stage).hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'lists-github-deploy',
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': `repo:doroshenk/lists:environment:${stage}`,
              },
            },
          }),
        ],
      },
    });
  });

  it('can only hand off to the CDK bootstrap roles', () => {
    const policies = template(stage).findResources('AWS::IAM::Policy');
    const statements = Object.values(policies).flatMap(
      (p: { Properties: { PolicyDocument: { Statement: unknown[] } } }) =>
        p.Properties.PolicyDocument.Statement,
    );

    expect(statements).toEqual([
      {
        Effect: 'Allow',
        Action: 'sts:AssumeRole',
        Resource: {
          'Fn::Join': ['', ['arn:aws:iam::', { Ref: 'AWS::AccountId' }, ':role/cdk-hnb659fds-*']],
        },
      },
    ]);
  });

  it('has no managed policies attached', () => {
    template(stage).hasResourceProperties('AWS::IAM::Role', {
      ManagedPolicyArns: Match.absent(),
    });
  });
});
