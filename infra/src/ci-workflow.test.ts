import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  uses?: string;
  run?: string;
}

interface Workflow {
  on: Record<string, { branches?: string[]; paths?: string[]; 'paths-ignore'?: string[] } | null>;
  permissions: Record<string, string>;
  jobs: Record<string, { name?: string; steps: Step[]; 'continue-on-error'?: boolean }>;
}

const workflow = (): Workflow =>
  parse(
    readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'),
  ) as Workflow;

const steps = (): Step[] => workflow().jobs.checks?.steps ?? [];

describe('CI workflow', () => {
  it('runs on every pull request and on pushes to main', () => {
    const { on } = workflow();

    // No branch or path filter: a required check that never starts would block the PR for good.
    expect(on).toHaveProperty('pull_request', null);
    expect(on.push?.branches).toEqual(['main']);
  });

  it('names its job "checks", which the branch rule requires by name', () => {
    expect(Object.keys(workflow().jobs)).toEqual(['checks']);
    expect(workflow().jobs.checks?.name).toBeUndefined();
  });

  it.each([
    'pnpm install --frozen-lockfile',
    'pnpm format:check',
    'pnpm lint',
    'pnpm typecheck',
    'pnpm coverage',
    'pnpm exec playwright install --with-deps chromium webkit',
    'pnpm exec playwright test',
  ])('runs %s', (command) => {
    expect(steps().map((step) => step.run)).toContain(command);
  });

  it('can only read the repository', () => {
    expect(workflow().permissions).toEqual({ contents: 'read' });
  });

  it('pins every action to a commit', () => {
    const actions = steps().flatMap((step) => step.uses ?? []);

    expect(actions).not.toHaveLength(0);
    for (const action of actions) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });
});
