import { afterEach, describe, expect, it, vi } from 'vitest';
import { graphql } from '../api/graphql';
import { sendErrorReport } from './amplify-report';

vi.mock('../api/graphql', () => ({ graphql: vi.fn() }));
afterEach(() => {
  vi.mocked(graphql).mockReset();
});

describe('sending an error report', () => {
  it('sends it to the API', async () => {
    const report = { name: 'TypeError', where: '/', stack: '' };
    await sendErrorReport(report);

    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('reportError'), report);
  });
});
