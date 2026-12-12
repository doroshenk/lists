import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildApp,
  createIamClient,
  expectedAlias,
  fetchAccountAliases,
  fetchConcurrencyLimit,
  resolverConcurrencyFor,
} from './app-builder';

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

    const ohio = ['GitHubDeploy', 'Email', 'Monitoring', 'Auth', 'Photos', 'Api'].map(
      (s) => `Lists-dev-${s}`,
    );
    expect(stacks).toEqual([...ohio, 'Lists-dev-Web']);
    for (const name of ohio)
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

describe('fetchConcurrencyLimit', () => {
  it('returns how many functions the account may run at once', async () => {
    const client = {
      send: () => Promise.resolve({ AccountLimit: { ConcurrentExecutions: 1000 } }),
    };

    await expect(fetchConcurrencyLimit(client)).resolves.toBe(1000);
  });

  it('says nothing if Lambda will not say, as before the deploy role may ask', async () => {
    const denied = Object.assign(new Error('Not allowed'), { name: 'AccessDeniedException' });

    await expect(fetchConcurrencyLimit({ send: () => Promise.resolve({}) })).resolves.toBe(
      undefined,
    );
    await expect(fetchConcurrencyLimit({ send: () => Promise.reject(denied) })).resolves.toBe(
      undefined,
    );
  });

  it('stops the deploy if asking fails otherwise, rather than drop the cap unseen', async () => {
    const throttled = Object.assign(new Error('Slow down'), { name: 'ThrottlingException' });

    await expect(fetchConcurrencyLimit({ send: () => Promise.reject(throttled) })).rejects.toThrow(
      'Slow down',
    );
  });
});

describe('resolverConcurrencyFor', () => {
  // Lambda keeps 100 for functions with none of their own.
  it.each([
    [1000, 20],
    [120, 20],
    [119, undefined],
    [10, undefined],
    [undefined, undefined],
  ])('reserves for the resolver only where the account has room: %s', (limit, reserved) => {
    expect(resolverConcurrencyFor(limit)).toBe(reserved);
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
