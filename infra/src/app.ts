import { fileURLToPath } from 'node:url';
import { App } from 'aws-cdk-lib';
import { buildApp, createIamClient, fetchAccountAliases } from './app-builder';

const app = new App();
buildApp(app, {
  stage: app.node.tryGetContext('stage'),
  account: process.env.CDK_DEFAULT_ACCOUNT,
  accountAliases: await fetchAccountAliases(createIamClient()),
  webAssetPath: fileURLToPath(new URL('../../web/dist', import.meta.url)),
}).synth();
