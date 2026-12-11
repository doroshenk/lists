import { describe, expect, it } from 'vitest';
import {
  byUser,
  inviteKey,
  itemKey,
  listInvites,
  listKey,
  memberKey,
  profileKey,
  uploadsKey,
} from './keys';

describe('table keys', () => {
  it('match docs/data-model.md', () => {
    expect(profileKey('u1')).toEqual({ pk: 'USER#u1', sk: 'PROFILE' });
    expect(listKey('l1')).toEqual({ pk: 'LIST#l1', sk: 'META' });
    expect(memberKey('l1', 'u1')).toEqual({ pk: 'LIST#l1', sk: 'MEMBER#u1' });
    expect(itemKey('l1', 'i1')).toEqual({ pk: 'LIST#l1', sk: 'ITEM#i1' });
    expect(inviteKey('h1')).toEqual({ pk: 'INVITE#h1', sk: 'INVITE' });
  });

  it('find the lists a person is on, through the index', () => {
    expect(byUser('u1', 'l1')).toEqual({ gsi1pk: 'USER#u1', gsi1sk: 'LIST#l1' });
  });

  it("find a list's invites, through the index", () => {
    expect(listInvites('l1', 'h1')).toEqual({ gsi1pk: 'LIST#l1', gsi1sk: 'INVITE#h1' });
  });

  it("keep a list's details next to its members, so one query reads both", () => {
    const keys = [
      itemKey('l1', 'i1').sk,
      listKey('l1').sk,
      memberKey('l1', 'u1').sk,
      memberKey('l1', 'zz').sk,
    ];

    expect([...keys].sort()).toEqual(['ITEM#i1', 'MEMBER#u1', 'MEMBER#zz', 'META']);
  });

  it.each(['', 'a#b'])('refuse an id that could be read as another key (%j)', (id) => {
    for (const make of [
      () => profileKey(id),
      () => listKey(id),
      () => memberKey('l1', id),
      () => itemKey('l1', id),
      () => inviteKey(id),
      () => byUser(id, 'l1'),
      () => listInvites(id, 'h1'),
      () => uploadsKey(id, 1),
    ])
      expect(make).toThrow('id');
  });
});
