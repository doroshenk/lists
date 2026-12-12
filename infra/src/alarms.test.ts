import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiStack } from './api-stack';
import { AuthStack } from './auth-stack';
import { MonitoringStack } from './monitoring-stack';
import { PhotosStack } from './photos-stack';

const synth = (stage: 'dev' | 'prod') => {
  const app = new App();
  const env = { account: '111111111111', region: 'us-east-2' };
  const { alerts } = new MonitoringStack(app, `Lists-${stage}-Monitoring`, { stage, env });
  const { userPool, userPoolClient, signIns } = new AuthStack(app, `Lists-${stage}-Auth`, {
    ...{ stage, env, alerts },
  });
  const { bucket: photos } = new PhotosStack(app, `Lists-${stage}-Photos`, { stage, env });
  const api = new ApiStack(app, `Lists-${stage}-Api`, {
    ...{ stage, env, userPool, userPoolClient, signIns, photos, alerts },
  });
  return Template.fromStack(api);
};

describe.each(['dev', 'prod'] as const)('alarms (%s)', (stage) => {
  let built: Template;
  beforeAll(() => {
    built = synth(stage);
  }, 120_000);

  /** The alarm with this name, which must email the alert topic. */
  const alarm = (name: string) => {
    const found = built.findResources('AWS::CloudWatch::Alarm', {
      Properties: { AlarmName: `lists-${stage}-${name}` },
    });
    const [only] = Object.values(found) as { Properties: Record<string, unknown> }[];
    expect(only, name).toBeDefined();
    expect(JSON.stringify(only?.Properties.AlarmActions)).toContain('Alerts');
    return only?.Properties ?? {};
  };
  /** The names of the metrics an alarm adds up. */
  const metricsOf = (properties: Record<string, unknown>) =>
    JSON.stringify(properties.Metrics ?? properties.MetricName).match(
      /"MetricName":"\w+"|^"\w+"$/g,
    );

  it('alerts when the API fails', () => {
    expect(alarm('api-errors')).toMatchObject({
      Namespace: 'AWS/AppSync',
      MetricName: '5XXError',
      Threshold: 5,
    });
  });

  it('alerts when the API keeps failing to answer, but not when it refuses someone', () => {
    expect(alarm('resolver-failures')).toMatchObject({
      Namespace: `Lists/${stage}`,
      MetricName: 'ResolverFailures',
    });
    built.hasResourceProperties('AWS::Logs::MetricFilter', {
      // The app's reports are not the resolver's failures, whatever is in them.
      FilterPattern: '"ERROR" -"Invoke Error" -"CLIENT_ERROR"',
      MetricTransformations: [Match.objectLike({ MetricName: 'ResolverFailures' })],
    });
  });

  it('alerts when the functions behind the API fail', () => {
    const properties = alarm('function-errors');
    expect(metricsOf(properties)).toEqual(Array(3).fill('"MetricName":"Errors"'));
    expect(JSON.stringify(properties.Metrics)).toMatch(/Publisher.*PhotoCleaner.*PushSender/);
  });

  it('alerts when photos are not cleaned up, or notifications not sent', () => {
    const properties = alarm('cleanup-failures');
    expect(JSON.stringify(properties.Metrics)).toMatch(/PhotoCleanerFailures.*PushFailures/);
    expect(properties.Threshold).toBe(1);
  });

  it('alerts when there is far more traffic than a family makes', () => {
    expect(alarm('traffic')).toMatchObject({
      Namespace: 'AWS/AppSync',
      MetricName: 'Requests',
      Period: 3600,
    });
  });

  it('alerts when many sign-in codes are emailed', () => {
    expect(alarm('sign-in-codes')).toMatchObject({
      Namespace: 'AWS/SES',
      MetricName: 'Send',
      Period: 3600,
    });
  });

  it("alerts when the app keeps failing on people's phones", () => {
    expect(alarm('app-errors')).toMatchObject({ MetricName: 'AppErrors' });
    built.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '"CLIENT_ERROR"',
      MetricTransformations: [Match.objectLike({ MetricName: 'AppErrors' })],
    });
  });

  it('alerts when the API refuses anyone for reaching a limit, once an hour at most', () => {
    expect(alarm('limit-reached')).toMatchObject({
      Namespace: `Lists/${stage}`,
      MetricName: 'LimitReached',
      Period: 3600,
      Threshold: 1,
    });
    built.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '"LIMIT_REACHED"',
      MetricTransformations: [Match.objectLike({ MetricName: 'LimitReached' })],
    });
  });

  it('ignores quiet times, when nothing is measured', () => {
    for (const [, { Properties }] of Object.entries(
      built.findResources('AWS::CloudWatch::Alarm'),
    ) as [string, { Properties: { TreatMissingData: string } }][])
      expect(Properties.TreatMissingData).toBe('notBreaching');
  });
});
