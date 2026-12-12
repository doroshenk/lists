import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ListAccountAliasesCommandOutput } from '@aws-sdk/client-iam';
import { IAMClient, ListAccountAliasesCommand } from '@aws-sdk/client-iam';
import {
  GetAccountSettingsCommand,
  type GetAccountSettingsCommandOutput,
} from '@aws-sdk/client-lambda';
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

interface LambdaSettings {
  send(command: GetAccountSettingsCommand): Promise<Partial<GetAccountSettingsCommandOutput>>;
}

/** How many functions the account may run at once, or undefined if Lambda will not say. */
export async function fetchConcurrencyLimit(client: LambdaSettings): Promise<number | undefined> {
  try {
    const { AccountLimit } = await client.send(new GetAccountSettingsCommand({}));
    return AccountLimit?.ConcurrentExecutions;
  } catch (error) {
    // The deploy role may ask only once a deploy has given it the right to. Anything else stops
    // the deploy, as going on without the limit would drop the cap an earlier deploy set.
    if ((error as Error).name === 'AccessDeniedException') return undefined;
    throw error;
  }
}

/** Lambda keeps 100 for functions with none set aside. */
const UNRESERVED = 100;
/** About 200 requests a second, far beyond a family, and a cap on what abuse can cost. */
const RESOLVER_CONCURRENCY = 20;

/**
 * How many resolvers may run at once. A new account may run only 10 functions at all, which is
 * a throttle already and leaves nothing to set aside.
 */
export const resolverConcurrencyFor = (limit: number | undefined): number | undefined =>
  limit !== undefined && limit - RESOLVER_CONCURRENCY >= UNRESERVED
    ? RESOLVER_CONCURRENCY
    : undefined;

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
    /** How many functions the account may run at once, if Lambda said. */
    concurrencyLimit?: number | undefined;
  },
): App {
  const { stage, account, accountAliases, webAssetPath, concurrencyLimit } = options;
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
    alerts,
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
    signIns: auth.signIns,
    photos: photos.bucket,
    alerts,
    resolverConcurrency: resolverConcurrencyFor(concurrencyLimit),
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
