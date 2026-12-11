import { beforeEach, describe, expect, it, vi } from 'vitest';
import { amplifyProfile } from './amplify-profile';

const mocks = vi.hoisted(() => ({
  graphql: vi.fn(),
  fetchAuthSession: vi.fn(),
  getCurrentUser: vi.fn(),
}));
vi.mock('../api/graphql', () => ({ graphql: mocks.graphql }));
vi.mock('aws-amplify/auth', () => mocks);

beforeEach(() => {
  vi.resetAllMocks();
});

const session = (payload: object) => ({ tokens: { idToken: { payload } } });

describe('amplifyProfile', () => {
  it('knows who is signed in', async () => {
    mocks.getCurrentUser.mockResolvedValue({ userId: 'u1' });

    expect(await amplifyProfile.userId()).toBe('u1');
  });

  it('does not know who is signed in when the session cannot be renewed', async () => {
    mocks.getCurrentUser.mockRejectedValue(new Error('NetworkError'));

    expect(await amplifyProfile.userId()).toBeUndefined();
  });

  it('loads the profile', async () => {
    mocks.graphql.mockResolvedValue({ me: { id: 'u1', displayName: null } });

    expect(await amplifyProfile.load()).toEqual({ id: 'u1', displayName: null });
  });

  it('deletes the account', async () => {
    mocks.graphql.mockResolvedValue({ deleteAccount: true });
    await amplifyProfile.deleteAccount();

    expect(mocks.graphql).toHaveBeenCalledWith(expect.stringContaining('deleteAccount'));
  });

  it('saves the name', async () => {
    mocks.graphql.mockResolvedValue({ updateDisplayName: { id: 'u1', displayName: 'Alex' } });

    expect(await amplifyProfile.save('Alex')).toEqual({ id: 'u1', displayName: 'Alex' });
    expect(mocks.graphql).toHaveBeenCalledWith(expect.stringContaining('updateDisplayName'), {
      displayName: 'Alex',
    });
  });

  it('suggests the name Google gave, cut to fit', async () => {
    mocks.fetchAuthSession.mockResolvedValue(session({ name: `  ${'a'.repeat(40)}` }));

    expect(await amplifyProfile.suggestedName()).toBe('a'.repeat(30));
  });

  it.each([
    ['there is no name', () => Promise.resolve(session({}))],
    ['the name is not text', () => Promise.resolve(session({ name: 5 }))],
    ['nobody is signed in', () => Promise.resolve({})],
    ['it cannot be read', () => Promise.reject(new Error('x'))],
  ])('suggests nothing when %s', async (_, answer) => {
    mocks.fetchAuthSession.mockImplementation(answer);

    expect(await amplifyProfile.suggestedName()).toBe('');
  });
});
