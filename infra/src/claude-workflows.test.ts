import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  uses?: string;
  with?: Record<string, unknown>;
}

interface Job {
  if?: string;
  permissions: Record<string, string>;
  steps: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
}

const read = (file: string): string =>
  readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');

const job = (file: string, name: string): Job => {
  const found = (parse(read(file)) as Workflow).jobs[name];
  if (!found) throw new Error(`${file} has no job named ${name}`);
  return found;
};

const claudeStep = (found: Job): Step => {
  const step = found.steps.find((each) => each.uses === 'anthropics/claude-code-action@v1');
  if (!step) throw new Error('no Claude step');
  return step;
};

describe.each([
  ['claude.yml', 'claude'],
  ['claude-code-review.yml', 'review'],
])('%s', (file, name) => {
  it('signs in with the subscription token and no API key', () => {
    expect(claudeStep(job(file, name)).with?.['claude_code_oauth_token']).toBe(
      '${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}',
    );
    expect(read(file)).not.toMatch(/anthropic_api_key|ANTHROPIC_API_KEY/);
  });

  it('keeps the default of ignoring people without write access, and bots', () => {
    expect(read(file)).not.toMatch(/allowed_non_write_users|allowed_bots|allow_fork_prs/);
  });

  it('never runs with the secrets of pull_request_target', () => {
    expect((parse(read(file)) as Workflow).on).not.toHaveProperty('pull_request_target');
  });
});

describe('claude.yml', () => {
  it('answers @claude in issues, comments and reviews', () => {
    const { on } = parse(read('claude.yml')) as Workflow;

    expect(Object.keys(on).sort()).toEqual([
      'issue_comment',
      'issues',
      'pull_request_review',
      'pull_request_review_comment',
    ]);
    expect(job('claude.yml', 'claude').if).toContain('@claude');
  });
});

describe('claude-code-review.yml', () => {
  const review = () => job('claude-code-review.yml', 'review');

  it('cannot change the code it reviews', () => {
    expect(review().permissions['contents']).toBe('read');
  });

  it('skips drafts, forks and Dependabot', () => {
    expect(review().if).toContain('!github.event.pull_request.draft');
    expect(review().if).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository',
    );
    expect(review().if).toContain("github.actor != 'dependabot[bot]'");
  });

  it('leaves a summary naming the commit, which /merge-pr looks for', () => {
    const prompt = String(claudeStep(review()).with?.['prompt']);

    expect(prompt).toContain('## Claude review');
    expect(prompt).toContain('${{ github.event.pull_request.head.sha }}');
  });
});
