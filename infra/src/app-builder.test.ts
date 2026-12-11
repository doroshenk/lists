import { App } from 'aws-cdk-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, createIamClient, expectedAlias, fetchAccountAliases } from './app-builder';

const dev = { stage: 'dev', account: '111111111111', accountAliases: ['doroshenk-lists-dev'] };

describe('buildApp', () => {
  it('creates the deploy-role and monitoring stacks for the stage, in Ohio', () => {
    const app = buildApp(new App(), dev);
    const stacks = app.node.children.map((c) => c.node.id);

    expect(stacks).toEqual(['Lists-dev-GitHubDeploy', 'Lists-dev-Email', 'Lists-dev-Monitoring']);
    const assembly = app.synth();
    expect(assembly.getStackByName('Lists-dev-GitHubDeploy').environment.region).toBe('us-east-2');
    expect(assembly.getStackByName('Lists-dev-Monitoring').environment.region).toBe('us-east-2');
  }, 60_000);

  it.each([undefined, 'staging'])('refuses an unknown stage (%s)', (stage) => {
    expect(() => buildApp(new App(), { ...dev, stage })).toThrow(/stage/);
  });

  it('refuses to run without an account', () => {
    expect(() => buildApp(new App(), { ...dev, account: undefined })).toThrow(/account/);
  });

  it.each([[[]], [['doroshenk-lists-prod']]])(
    "refuses credentials for an account whose alias is not the stage's (%j)",
    (accountAliases) => {
      expect(() => buildApp(new App(), { ...dev, accountAliases })).toThrow(/doroshenk-lists-dev/);
    },
  );

  it('names the expected alias after the stage', () => {
    expect(expectedAlias('prod')).toBe('doroshenk-lists-prod');
  });
});

describe('fetchAccountAliases', () => {
  it('returns the aliases IAM reports', async () => {
    const client = { send: () => Promise.resolve({ AccountAliases: ['doroshenk-lists-dev'] }) };

    await expect(fetchAccountAliases(client)).resolves.toEqual(['doroshenk-lists-dev']);
  });

  it('treats a missing list as no aliases', async () => {
    await expect(fetchAccountAliases({ send: () => Promise.resolve({}) })).resolves.toEqual([]);
  });
});

describe('createIamClient', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the app region whatever the environment says', async () => {
    vi.stubEnv('AWS_REGION', 'eu-west-1');

    await expect(createIamClient().config.region()).resolves.toBe('us-east-2');
  });
});
