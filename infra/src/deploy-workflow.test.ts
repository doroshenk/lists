import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  uses?: string;
  run?: string;
  'working-directory'?: string;
  with?: Record<string, unknown>;
}

interface Job {
  if?: string;
  environment?: string;
  steps: Step[];
}

interface Workflow {
  on: { push?: { branches?: string[] }; workflow_dispatch?: unknown };
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
}

const text = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
const workflow = parse(text) as Workflow;
const job = (name: string): Job => {
  const found = workflow.jobs[name];
  if (!found) throw new Error(`no ${name} job`);
  return found;
};

describe('deploy workflow', () => {
  it('runs on merges to main, and by hand for prod', () => {
    expect(workflow.on.push?.branches).toEqual(['main']);
    expect(workflow.on).toHaveProperty('workflow_dispatch');
  });

  it('only gets short-lived AWS credentials, never stored keys', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(text).not.toMatch(/aws-access-key-id|aws-secret-access-key/);
  });

  it.each([
    ['dev', "github.event_name == 'push'"],
    // A hand-started run can come from any branch, so prod also insists on main.
    ['prod', "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'"],
  ])('deploys %s from its own GitHub environment', (stage, trigger) => {
    const deploy = job(stage);

    // The environment is what the AWS role trusts, and prod's requires John's approval.
    expect(deploy.environment).toBe(stage);
    expect(deploy.if).toBe(trigger);

    const credentials = deploy.steps.find((s) =>
      s.uses?.startsWith('aws-actions/configure-aws-credentials@'),
    );
    expect(credentials?.with).toMatchObject({
      'role-to-assume': '${{ secrets.AWS_DEPLOY_ROLE_ARN }}',
      'aws-region': 'us-east-2',
    });
    expect(deploy.steps.map((s) => s.run)).toContain(
      `pnpm exec cdk deploy --all -c stage=${stage} --require-approval never`,
    );
  });

  it.each(['dev', 'prod'])(
    'builds the web app for %s before it has AWS credentials, then deploys it',
    (stage) => {
      const steps = job(stage).steps;
      const build = steps.findIndex(
        (s) => s.run === 'pnpm exec vite build' && s['working-directory'] === 'web',
      );
      const credentials = steps.findIndex((s) =>
        s.uses?.startsWith('aws-actions/configure-aws-credentials@'),
      );
      const deploy = steps.findIndex((s) => s.run?.startsWith('pnpm exec cdk deploy'));

      expect(build).toBeGreaterThan(-1);
      expect(build).toBeLessThan(credentials);
      expect(credentials).toBeLessThan(deploy);
    },
  );

  it('pins every action to a commit', () => {
    for (const each of Object.values(workflow.jobs))
      for (const step of each.steps) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
  });
});
