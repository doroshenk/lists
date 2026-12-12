import { fileURLToPath } from 'node:url';
import { App } from 'aws-cdk-lib';
import { LambdaClient } from '@aws-sdk/client-lambda';
import {
  REGION,
  buildApp,
  createIamClient,
  fetchAccountAliases,
  fetchConcurrencyLimit,
} from './app-builder';

const app = new App();
buildApp(app, {
  stage: app.node.tryGetContext('stage'),
  account: process.env.CDK_DEFAULT_ACCOUNT,
  accountAliases: await fetchAccountAliases(createIamClient()),
  concurrencyLimit: await fetchConcurrencyLimit(new LambdaClient({ region: REGION })),
  webAssetPath: fileURLToPath(new URL('../../web/dist', import.meta.url)),
}).synth();
