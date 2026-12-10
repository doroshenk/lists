import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const read = (file: string): string =>
  readFileSync(new URL(`../../.github/${file}`, import.meta.url), 'utf8');

interface Update {
  'package-ecosystem': string;
  directory: string;
  groups?: Record<string, { 'update-types'?: string[] }>;
}

interface Step {
  uses?: string;
  run?: string;
  if?: string;
}

interface Workflow {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, { if?: string; steps: Step[] }>;
}

describe('dependabot.yml', () => {
  const updates = (): Update[] => (parse(read('dependabot.yml')) as { updates: Update[] }).updates;

  it('updates npm packages and GitHub Actions from the repo root', () => {
    expect(updates().map((u) => [u['package-ecosystem'], u.directory])).toEqual([
      ['npm', '/'],
      ['github-actions', '/'],
    ]);
  });

  it('groups patch and minor updates so each ecosystem opens one PR for them', () => {
    for (const update of updates()) {
      const types = Object.values(update.groups ?? {}).flatMap((g) => g['update-types'] ?? []);

      expect(types.sort()).toEqual(['minor', 'patch']);
    }
  });
});

describe('dependabot-auto-merge.yml', () => {
  const workflow = (): Workflow => parse(read('workflows/dependabot-auto-merge.yml')) as Workflow;
  const job = () => {
    const found = workflow().jobs['auto-merge'];
    if (!found) throw new Error('no auto-merge job');
    return found;
  };

  it('runs on pull requests, never with pull_request_target secrets', () => {
    expect(Object.keys(workflow().on)).toEqual(['pull_request']);
  });

  it('only acts on PRs opened by Dependabot', () => {
    expect(job().if).toContain("github.event.pull_request.user.login == 'dependabot[bot]'");
  });

  it('turns on auto-merge for patch and minor updates only, leaving majors for John', () => {
    const merge = job().steps.find((s) => s.run?.includes('gh pr merge'));

    expect(merge?.run).toContain('--auto');
    expect(merge?.run).not.toContain('--admin');
    expect(merge?.if).toContain('version-update:semver-patch');
    expect(merge?.if).toContain('version-update:semver-minor');
    expect(merge?.if).not.toContain('semver-major');
  });

  it('never auto-merges GitHub Actions updates, which change .github/ and so wait for John', () => {
    const merge = job().steps.find((s) => s.run?.includes('gh pr merge'));

    expect(merge?.if).toContain("steps.metadata.outputs.package-ecosystem == 'npm_and_yarn'");
  });

  it('has only the access merging needs', () => {
    expect(workflow().permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
  });

  it('pins every action to a commit', () => {
    for (const step of job().steps) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
  });
});
