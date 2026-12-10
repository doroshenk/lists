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
const REPO = 'doroshenk/lists';

export interface GitHubDeployStackProps extends StackProps {
  stage: Stage;
}

/**
 * The role GitHub Actions assumes to deploy, with short-lived credentials and no stored keys.
 * Only jobs in this repo's GitHub environment for the stage can assume it, and it can only hand
 * off to the roles `cdk bootstrap` created.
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
          [`${GITHUB_ISSUER}:sub`]: `repo:${REPO}:environment:${props.stage}`,
        },
      }),
    });

    role.addToPolicy(
      new PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*`],
      }),
    );
  }
}
