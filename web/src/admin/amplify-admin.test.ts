import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { AdminRefused } from './admin';
import { amplifyAdmin } from './amplify-admin';

const graphql = vi.hoisted(() => vi.fn());
vi.mock('../api/graphql', async (original) => ({
  ...(await original<typeof import('../api/graphql')>()),
  graphql,
}));

beforeEach(() => {
  graphql.mockReset();
});

describe('amplifyAdmin', () => {
  it('asks the API for everyone', async () => {
    graphql.mockResolvedValue({ adminPeople: [{ id: 'u1' }] });

    expect(await amplifyAdmin.people()).toEqual([{ id: 'u1' }]);
    const [query] = graphql.mock.calls[0] as [string];
    for (const field of [
      'adminPeople',
      'email',
      'displayName',
      'signedUpAt',
      'signIn',
      'lastActiveAt',
      'listsOwned',
      'listsJoined',
      'activeItems',
      'invitesSent',
      'photosThisHour',
      'codesThisHour',
      'errorReportsToday',
      'flags',
    ])
      expect(query).toContain(field);
  });

  it.each([
    ['AppSync', 'Not Authorized to access adminPeople on type Query'],
    ['the resolver', 'NOT_ALLOWED'],
  ])('says when %s refuses someone who is not an admin', async (_, code) => {
    graphql.mockRejectedValue(new ApiProblem(code));

    await expect(amplifyAdmin.people()).rejects.toBeInstanceOf(AdminRefused);
  });

  it('passes other problems on', async () => {
    graphql.mockRejectedValue(new ApiProblem('OFFLINE'));

    await expect(amplifyAdmin.people()).rejects.toMatchObject({ code: 'OFFLINE' });
  });
});
