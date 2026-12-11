import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Workflow {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<
    string,
    {
      if?: string;
      environment?: string;
      steps: { uses?: string; run?: string; with?: Record<string, unknown> }[];
    }
  >;
}

const text = readFileSync(new URL('../../.github/workflows/nightly.yml', import.meta.url), 'utf8');
const workflow = parse(text) as Workflow;
const job = workflow.jobs.dev;
const steps = job?.steps ?? [];

describe('nightly workflow', () => {
  it('runs every night, and by hand', () => {
    expect(workflow.on).toEqual({
      schedule: [{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) as unknown }],
      workflow_dispatch: null,
    });
  });

  it('tests dev from main, with short-lived AWS credentials', () => {
    expect(job?.environment).toBe('dev');
    expect(job?.if).toBe("github.ref == 'refs/heads/main'");
    expect(workflow.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(text).not.toMatch(/aws-access-key-id|aws-secret-access-key/);
  });

  it('only has AWS credentials once everything is installed', () => {
    const runs = steps.map((step) => step.run ?? '');
    const credentials = steps.findIndex((s) =>
      s.uses?.startsWith('aws-actions/configure-aws-credentials@'),
    );

    expect(runs.findIndex((r) => r.includes('playwright install'))).toBeLessThan(credentials);
    expect(runs.findIndex((r) => r.includes('playwright test'))).toBeGreaterThan(credentials);
  });

  it('keeps the account number, and anything the tests saw, out of its public log', () => {
    const credentials = steps.find((s) =>
      s.uses?.startsWith('aws-actions/configure-aws-credentials@'),
    );

    expect(credentials?.with?.['mask-aws-account-id']).toBe(true);
    expect(text).toContain('::add-mask::');
    expect(text).not.toContain('upload-artifact');
  });

  it('pins every action to a commit', () => {
    for (const step of steps) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
  });
});
