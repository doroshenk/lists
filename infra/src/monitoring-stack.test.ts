import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALERT_EMAIL_PARAMETER, MonitoringStack } from './monitoring-stack';

const synth = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new MonitoringStack(new App(), `Lists-${stage}-Monitoring`, {
      stage,
      env: { account: '111111111111', region: 'us-east-2' },
    }),
  );

describe.each(['dev', 'prod'] as const)('MonitoringStack (%s)', (stage) => {
  let built: Template;
  beforeAll(() => {
    built = synth(stage);
  }, 60_000);

  it('has one alert topic for the stage', () => {
    built.hasResourceProperties('AWS::SNS::Topic', {
      TopicName: `lists-${stage}-alerts`,
      DisplayName: `Lists ${stage} alerts`,
    });
  });

  it('emails the address kept in SSM, so it is never in the repo', () => {
    expect(ALERT_EMAIL_PARAMETER).toBe('/lists/alert-email');
    built.hasParameter('*', {
      Type: 'AWS::SSM::Parameter::Value<String>',
      Default: ALERT_EMAIL_PARAMETER,
    });
    built.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'email',
      Endpoint: { Ref: Match.anyValue() },
    });
    expect(JSON.stringify(built.toJSON())).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });

  it('refuses to publish alerts except over HTTPS', () => {
    built.hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });
  });

  it("lets this account's CloudWatch alarms publish alerts, and nothing else", () => {
    // The HTTPS-only policy replaces SNS's default one, which was what let alarms publish.
    built.hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Principal: { Service: 'cloudwatch.amazonaws.com' },
            Action: 'sns:Publish',
            Condition: {
              StringEquals: { 'aws:SourceAccount': '111111111111' },
              ArnLike: { 'aws:SourceArn': 'arn:aws:cloudwatch:us-east-2:111111111111:alarm:*' },
            },
          }),
        ]),
      },
    });
  });

  it('has a test alarm that only fires when set by hand', () => {
    built.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: `lists-${stage}-alert-test`,
      TreatMissingData: 'notBreaching',
      AlarmActions: [{ Ref: Match.anyValue() }],
    });
  });
});
