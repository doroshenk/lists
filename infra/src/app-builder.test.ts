import { describe, expect, it } from 'vitest';
import { buildApp } from './app-builder';

describe('buildApp', () => {
  it('creates the deploy-role stack for the stage, in Ohio', () => {
    const app = buildApp({ stage: 'dev', account: '111111111111' });
    const stacks = app.node.children.map((c) => c.node.id);

    expect(stacks).toEqual(['Lists-dev-GitHubDeploy']);
    expect(app.synth().getStackByName('Lists-dev-GitHubDeploy').environment.region).toBe(
      'us-east-2',
    );
  });

  it.each([undefined, 'staging'])('refuses an unknown stage (%s)', (stage) => {
    expect(() => buildApp({ stage, account: '111111111111' })).toThrow(/stage/);
  });

  it('refuses to run without an account', () => {
    expect(() => buildApp({ stage: 'dev', account: undefined })).toThrow(/account/);
  });
});
