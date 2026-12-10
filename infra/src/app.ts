import { App } from 'aws-cdk-lib';
import { buildApp } from './app-builder';

const app = new App();
buildApp(app, {
  stage: app.node.tryGetContext('stage'),
  account: process.env.CDK_DEFAULT_ACCOUNT,
}).synth();
