import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GROCERIES } from '../lists/fake-lists';
import { amplifyInvites } from './amplify-invites';
import { COSTCO } from './fake-invites';

const graphql = vi.hoisted(() => vi.fn());
vi.mock('../api/graphql', () => ({ graphql }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('amplifyInvites', () => {
  it('makes an invite', async () => {
    graphql.mockResolvedValue({ createInvite: { token: 't' } });

    expect(await amplifyInvites.create('l1')).toBe('t');
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('createInvite('), {
      listId: 'l1',
    });
  });

  it('reads an invite', async () => {
    graphql.mockResolvedValue({ invite: COSTCO });

    expect(await amplifyInvites.read('t')).toEqual(COSTCO);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('invite('), { token: 't' });
  });

  it('accepts an invite', async () => {
    graphql.mockResolvedValue({ acceptInvite: GROCERIES });

    expect(await amplifyInvites.accept('t')).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('acceptInvite('), { token: 't' });
  });

  it('declines an invite', async () => {
    graphql.mockResolvedValue({ declineInvite: true });
    await amplifyInvites.decline('t');

    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('declineInvite('), { token: 't' });
  });
});
