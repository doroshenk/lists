import { App, Aspects, CfnResource, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { Code, Function as LambdaFunction, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { describe, expect, it } from 'vitest';
import { DefaultLogRetention } from './log-retention';

const code = Code.fromInline('exports.handler = async () => {};');

const stackWith = (add: (stack: Stack) => void): Template => {
  const app = new App();
  const stack = new Stack(app, 'Test', { env: { account: '111111111111', region: 'us-east-2' } });
  add(stack);
  Aspects.of(app).add(new DefaultLogRetention());
  return Template.fromStack(stack);
};

describe('DefaultLogRetention', () => {
  it('keeps the logs of each function for 14 days', () => {
    const built = stackWith((stack) => {
      new LambdaFunction(stack, 'Fn', {
        runtime: Runtime.NODEJS_22_X,
        handler: 'index.handler',
        code,
      });
    });

    built.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
    built.hasResourceProperties('AWS::Lambda::Function', {
      LoggingConfig: { LogGroup: { Ref: Match.stringLikeRegexp('Logs') } },
    });
  }, 60_000);

  it('also covers functions CDK adds itself, which are plain CloudFormation resources', () => {
    const built = stackWith((stack) => {
      new CfnResource(stack, 'Provider', {
        type: 'AWS::Lambda::Function',
        properties: { Runtime: 'nodejs22.x', Handler: 'index.handler', Code: { ZipFile: 'x' } },
      });
    });

    built.resourceCountIs('AWS::Logs::LogGroup', 1);
    built.hasResourceProperties('AWS::Lambda::Function', {
      LoggingConfig: { LogGroup: Match.anyValue() },
    });
  });

  it('leaves a function that already has its own log group alone', () => {
    const built = stackWith((stack) => {
      const logGroup = new LogGroup(stack, 'Own', { retention: RetentionDays.ONE_WEEK });
      new LambdaFunction(stack, 'Fn', {
        runtime: Runtime.NODEJS_22_X,
        handler: 'index.handler',
        code,
        logGroup,
      });
    });

    built.resourceCountIs('AWS::Logs::LogGroup', 1);
    built.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 });
  });

  it('touches nothing but functions', () => {
    const built = stackWith((stack) => {
      new LogGroup(stack, 'Other', { retention: RetentionDays.ONE_MONTH });
    });

    expect(Object.keys(built.findResources('AWS::Logs::LogGroup'))).toHaveLength(1);
  });
});
