import { Duration, Stack, type StackProps } from 'aws-cdk-lib';
import {
  OpenIdConnectProvider,
  PolicyStatement,
  Role,
  WebIdentityPrincipal,
} from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';

export type Stage = 'dev' | 'prod';

const GITHUB_ISSUER = 'token.actions.githubusercontent.com';
// GitHub's immutable subject names the owner and repo by ID as well as by name, so a renamed or
// recreated repo cannot match. The repo's OIDC settings add job_workflow_ref to the subject.
const REPO_SUBJECT = 'repo:doroshenk@26264461/lists@1489068432';
const DEPLOY_WORKFLOW = 'doroshenk/lists/.github/workflows/deploy.yml@refs/heads/main';

export interface GitHubDeployStackProps extends StackProps {
  stage: Stage;
}

/**
 * The role GitHub Actions assumes to deploy, with short-lived credentials and no stored keys.
 * Only deploy.yml on main, running in this repo's GitHub environment for the stage, can assume it.
 * It can read the account alias (the app checks it) and hand off to the roles `cdk bootstrap`
 * created, nothing else.
 */
export class GitHubDeployStack extends Stack {
  constructor(scope: Construct, id: string, props: GitHubDeployStackProps) {
    super(scope, id, props);

    const provider = new OpenIdConnectProvider(this, 'GitHubProvider', {
      url: `https://${GITHUB_ISSUER}`,
      clientIds: ['sts.amazonaws.com'],
    });

    const role = new Role(this, 'DeployRole', {
      roleName: 'lists-github-deploy',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          [`${GITHUB_ISSUER}:aud`]: 'sts.amazonaws.com',
          [`${GITHUB_ISSUER}:sub`]: `${REPO_SUBJECT}:environment:${props.stage}:job_workflow_ref:${DEPLOY_WORKFLOW}`,
        },
      }),
    });

    role.addToPolicy(
      new PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*`],
      }),
    );
    role.addToPolicy(
      new PolicyStatement({ actions: ['iam:ListAccountAliases'], resources: ['*'] }),
    );
  }
}
