import { IAMClient } from '@aws-sdk/client-iam';
import { App } from 'aws-cdk-lib';
import { buildApp, fetchAccountAliases } from './app-builder';

const app = new App();
buildApp(app, {
  stage: app.node.tryGetContext('stage'),
  account: process.env.CDK_DEFAULT_ACCOUNT,
  accountAliases: await fetchAccountAliases(new IAMClient({})),
}).synth();
