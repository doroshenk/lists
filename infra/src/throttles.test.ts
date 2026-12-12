import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { ApiStack } from './api-stack';
import { AuthStack } from './auth-stack';
import { MonitoringStack } from './monitoring-stack';
import { PhotosStack } from './photos-stack';

const synth = (resolverConcurrency?: number) => {
  const app = new App();
  const stage = 'dev';
  const env = { account: '111111111111', region: 'us-east-2' };
  const { alerts } = new MonitoringStack(app, `Lists-${stage}-Monitoring`, { stage, env });
  const { userPool, userPoolClient, signIns } = new AuthStack(app, `Lists-${stage}-Auth`, {
    ...{ stage, env, alerts },
  });
  const { bucket: photos } = new PhotosStack(app, `Lists-${stage}-Photos`, { stage, env });
  return Template.fromStack(
    new ApiStack(app, `Lists-${stage}-Api`, {
      ...{ stage, env, userPool, userPoolClient, signIns, photos, alerts, resolverConcurrency },
    }),
  );
};

/** The Lambda function whose logical id starts with this. */
const functionNamed = (built: Template, name: string) => {
  const [found] = Object.entries(built.findResources('AWS::Lambda::Function')).filter(([id]) =>
    id.startsWith(name),
  );
  return (found?.[1] as { Properties: Record<string, unknown> } | undefined)?.Properties;
};

describe('throttles', () => {
  it('answers no request that would run more than a few resolvers', () => {
    synth().hasResourceProperties('AWS::AppSync::GraphQLApi', {
      QueryDepthLimit: 5,
      ResolverCountLimit: 10,
    });
  }, 120_000);

  it('runs only so many resolvers at once, where the account has room to set it aside', () => {
    expect(functionNamed(synth(20), 'Resolver')?.ReservedConcurrentExecutions).toBe(20);
    expect(functionNamed(synth(), 'Resolver')).not.toHaveProperty('ReservedConcurrentExecutions');
  }, 120_000);

  it('sends only a couple of notifications at once', () => {
    synth().hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      EventSourceArn: Match.objectLike({
        'Fn::GetAtt': [Match.stringLikeRegexp('^PushQueue'), 'Arn'],
      }),
      ScalingConfig: { MaximumConcurrency: 2 },
    });
  }, 120_000);
});
