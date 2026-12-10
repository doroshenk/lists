import { App } from 'aws-cdk-lib';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app-builder';

describe('buildApp', () => {
  it('creates the deploy-role stack for the stage, in Ohio', () => {
    const app = buildApp(new App(), { stage: 'dev', account: '111111111111' });
    const stacks = app.node.children.map((c) => c.node.id);

    expect(stacks).toEqual(['Lists-dev-GitHubDeploy']);
    expect(app.synth().getStackByName('Lists-dev-GitHubDeploy').environment.region).toBe(
      'us-east-2',
    );
  }, 60_000);

  it.each([undefined, 'staging'])('refuses an unknown stage (%s)', (stage) => {
    expect(() => buildApp(new App(), { stage, account: '111111111111' })).toThrow(/stage/);
  });

  it('refuses to run without an account', () => {
    expect(() => buildApp(new App(), { stage: 'dev', account: undefined })).toThrow(/account/);
  });
});
