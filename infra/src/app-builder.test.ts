import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, createIamClient, expectedAlias, fetchAccountAliases } from './app-builder';

const webBuild = mkdtempSync(join(tmpdir(), 'lists-web-'));
writeFileSync(join(webBuild, 'index.html'), '<!doctype html><title>Lists</title>');
mkdirSync(join(webBuild, 'assets'));

const dev = {
  stage: 'dev',
  account: '111111111111',
  accountAliases: ['doroshenk-lists-dev'],
  webAssetPath: webBuild,
};

describe('buildApp', () => {
  it('creates the Ohio stacks and the web stack in Virginia', () => {
    const app = buildApp(new App(), dev);
    const stacks = app.node.children.map((c) => c.node.id);
    const assembly = app.synth();

    expect(stacks).toEqual([
      'Lists-dev-GitHubDeploy',
      'Lists-dev-Email',
      'Lists-dev-Monitoring',
      'Lists-dev-Web',
    ]);
    for (const name of ['Lists-dev-GitHubDeploy', 'Lists-dev-Email', 'Lists-dev-Monitoring'])
      expect(assembly.getStackByName(name).environment.region).toBe('us-east-2');
    // CloudFront only accepts certificates from us-east-1.
    expect(assembly.getStackByName('Lists-dev-Web').environment.region).toBe('us-east-1');
  }, 60_000);

  it('asks for the web app to be built first when there is no build', () => {
    expect(() => buildApp(new App(), { ...dev, webAssetPath: join(webBuild, 'missing') })).toThrow(
      /vite build/,
    );
  });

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
