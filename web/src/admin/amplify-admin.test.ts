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
      'blocked',
      'you',
      'flags',
    ])
      expect(query).toContain(field);
  });

  it("asks for a person's photos", async () => {
    const answer = { email: 'sam@example.com', photos: [{ photoId: 'p1', url: 'u' }] };
    graphql.mockResolvedValue({ adminPhotos: answer });

    expect(await amplifyAdmin.photos('sam')).toEqual(answer);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('adminPhotos'), {
      userId: 'sam',
    });
  });

  it('asks for the admin log', async () => {
    const entry = { at: 1, action: 'Viewed photos', email: 'sam@example.com' };
    graphql.mockResolvedValue({ adminLog: [entry] });

    expect(await amplifyAdmin.log()).toEqual([entry]);
  });

  it('blocks, unblocks and deletes', async () => {
    graphql.mockResolvedValue({});

    await amplifyAdmin.block('sam');
    await amplifyAdmin.unblock('sam');
    await amplifyAdmin.remove('sam', 'sam@example.com');

    expect(graphql.mock.calls).toEqual([
      [expect.stringContaining('adminBlock(userId: $userId)'), { userId: 'sam' }],
      [expect.stringContaining('adminUnblock(userId: $userId)'), { userId: 'sam' }],
      [
        expect.stringContaining('adminDelete(userId: $userId, email: $email)'),
        { userId: 'sam', email: 'sam@example.com' },
      ],
    ]);
  });

  it('says when AppSync refuses photos or the log too', async () => {
    graphql.mockRejectedValue(new ApiProblem('Not Authorized to access adminLog on type Query'));

    await expect(amplifyAdmin.photos('sam')).rejects.toBeInstanceOf(AdminRefused);
    await expect(amplifyAdmin.log()).rejects.toBeInstanceOf(AdminRefused);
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
