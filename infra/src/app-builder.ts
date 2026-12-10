import { App } from 'aws-cdk-lib';
import { GitHubDeployStack, type Stage } from './github-deploy-stack';

export const REGION = 'us-east-2';

const isStage = (value: unknown): value is Stage => value === 'dev' || value === 'prod';

/**
 * Builds the CDK app for one stage. The account comes from the caller's AWS credentials, so no
 * account number is ever written into this public repo.
 */
export function buildApp(app: App, options: { stage: unknown; account: string | undefined }): App {
  const { stage, account } = options;
  if (!isStage(stage)) throw new Error(`Pass the stage with -c stage=dev or -c stage=prod`);
  if (!account) throw new Error('No AWS account: sign in to the stage account first');

  new GitHubDeployStack(app, `Lists-${stage}-GitHubDeploy`, {
    stage,
    env: { account, region: REGION },
  });
  return app;
}
