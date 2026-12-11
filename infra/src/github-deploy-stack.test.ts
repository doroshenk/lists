import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { GitHubDeployStack } from './github-deploy-stack';

const synth = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new GitHubDeployStack(new App(), `Lists-${stage}-GitHubDeploy`, {
      stage,
      env: { account: '111111111111', region: 'us-east-2' },
    }),
  );

describe.each(['dev', 'prod'] as const)('GitHubDeployStack (%s)', (stage) => {
  let built: Template;
  // The first synth loads aws-cdk-lib, which can take longer than a test's 5 seconds.
  beforeAll(() => {
    built = synth(stage);
  }, 60_000);

  it('trusts GitHub Actions as an identity provider', () => {
    built.hasResourceProperties('Custom::AWSCDKOpenIdConnectProvider', {
      Url: 'https://token.actions.githubusercontent.com',
      ClientIDList: ['sts.amazonaws.com'],
    });
  });

  it(`lets only deploy.yml on main, in this repo's ${stage} environment, assume the deploy role`, () => {
    built.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'lists-github-deploy',
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                // GitHub's immutable subject names the owner and repo by ID, so a renamed or
                // recreated repo cannot match. The repo's OIDC settings add job_workflow_ref.
                'token.actions.githubusercontent.com:sub': `repo:doroshenk@26264461/lists@1489068432:environment:${stage}:job_workflow_ref:doroshenk/lists/.github/workflows/deploy.yml@refs/heads/main`,
              },
            },
          }),
        ],
      },
    });
  });

  it('can only read the account alias and hand off to the CDK bootstrap roles', () => {
    const policies = built.findResources('AWS::IAM::Policy');
    const statements = Object.values(policies).flatMap(
      (p) =>
        (p as { Properties: { PolicyDocument: { Statement: unknown[] } } }).Properties
          .PolicyDocument.Statement,
    );

    expect(statements).toEqual([
      {
        Effect: 'Allow',
        Action: 'sts:AssumeRole',
        Resource: 'arn:aws:iam::111111111111:role/cdk-hnb659fds-*',
      },
      { Effect: 'Allow', Action: 'iam:ListAccountAliases', Resource: '*' },
      { Effect: 'Allow', Action: 'lambda:GetAccountSettings', Resource: '*' },
    ]);
  });

  it('has no managed policies attached', () => {
    built.hasResourceProperties('AWS::IAM::Role', {
      ManagedPolicyArns: Match.absent(),
    });
  });
});
