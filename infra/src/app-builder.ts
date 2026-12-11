import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ListAccountAliasesCommandOutput } from '@aws-sdk/client-iam';
import { IAMClient, ListAccountAliasesCommand } from '@aws-sdk/client-iam';
import { App, Aspects } from 'aws-cdk-lib';
import { ApiStack } from './api-stack';
import { AuthStack } from './auth-stack';
import { EmailStack } from './email-stack';
import { GitHubDeployStack, type Stage } from './github-deploy-stack';
import { DefaultLogRetention } from './log-retention';
import { MonitoringStack } from './monitoring-stack';
import { PhotosStack } from './photos-stack';
import { WebStack } from './web-stack';

export const REGION = 'us-east-2';
/** CloudFront only takes certificates from us-east-1, so the web stack lives there. */
export const WEB_REGION = 'us-east-1';

/** An IAM client that does not depend on AWS_REGION or the profile's region being set. */
export const createIamClient = (): IAMClient => new IAMClient({ region: REGION });

const isStage = (value: unknown): value is Stage => value === 'dev' || value === 'prod';

/** Each account carries an IAM alias naming its stage, which is safe to keep in a public repo. */
export const expectedAlias = (stage: Stage): string => `doroshenk-lists-${stage}`;

export async function fetchAccountAliases(client: {
  send(command: ListAccountAliasesCommand): Promise<Partial<ListAccountAliasesCommandOutput>>;
}): Promise<string[]> {
  const result = await client.send(new ListAccountAliasesCommand({}));
  return result.AccountAliases ?? [];
}

/**
 * Builds the CDK app for one stage. The account comes from the caller's AWS credentials, so no
 * account number is ever written into this public repo. The account's alias must name the stage,
 * so prod code is never deployed into the dev account, or the reverse.
 */
export function buildApp(
  app: App,
  options: {
    stage: unknown;
    account: string | undefined;
    accountAliases: string[];
    /** The built web app, `web/dist`. */
    webAssetPath: string;
  },
): App {
  const { stage, account, accountAliases, webAssetPath } = options;
  if (!isStage(stage)) throw new Error(`Pass the stage with -c stage=dev or -c stage=prod`);
  if (!account) throw new Error('No AWS account: sign in to the stage account first');
  if (!accountAliases.includes(expectedAlias(stage)))
    throw new Error(
      `These credentials are not for the ${stage} account: its alias should be ${expectedAlias(stage)}`,
    );

  if (!existsSync(join(webAssetPath, 'index.html')))
    throw new Error(`No web app build at ${webAssetPath}: run pnpm exec vite build in web/ first`);

  new GitHubDeployStack(app, `Lists-${stage}-GitHubDeploy`, {
    stage,
    env: { account, region: REGION },
  });
  const email = new EmailStack(app, `Lists-${stage}-Email`, {
    stage,
    env: { account, region: REGION },
  });
  const { alerts } = new MonitoringStack(app, `Lists-${stage}-Monitoring`, {
    stage,
    env: { account, region: REGION },
  });
  // Cognito checks that SES has verified the sending domain, so the domain comes first.
  const auth = new AuthStack(app, `Lists-${stage}-Auth`, {
    stage,
    env: { account, region: REGION },
  });
  auth.addStackDependency(email);
  const photos = new PhotosStack(app, `Lists-${stage}-Photos`, {
    stage,
    env: { account, region: REGION },
  });
  const api = new ApiStack(app, `Lists-${stage}-Api`, {
    stage,
    userPool: auth.userPool,
    userPoolClient: auth.userPoolClient,
    photos: photos.bucket,
    alerts,
    env: { account, region: REGION },
  });
  // The web app's settings come from the API stack.
  new WebStack(app, `Lists-${stage}-Web`, {
    stage,
    assetPath: webAssetPath,
    authRegion: REGION,
    env: { account, region: WEB_REGION },
  }).addStackDependency(api);

  Aspects.of(app).add(new DefaultLogRetention());
  return app;
}
