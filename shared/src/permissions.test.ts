import { describe, expect, it } from 'vitest';
import { type Action, type Role, can } from './permissions';

// The permissions table in docs/plan.md, one row per action: [action, owner, member].
const table: [Action, boolean, boolean][] = [
  [{ type: 'addItem' }, true, true],
  [{ type: 'editItem' }, true, true],
  [{ type: 'checkItem' }, true, true],
  [{ type: 'starItem' }, true, true],
  [{ type: 'deleteItem' }, true, true],
  [{ type: 'clearChecked' }, true, true],
  [{ type: 'renameList' }, true, true],
  [{ type: 'changeListIcon' }, true, true],
  [{ type: 'invite' }, true, true],
  [{ type: 'revokeInvite', sentByActor: true }, true, true],
  [{ type: 'revokeInvite', sentByActor: false }, true, false],
  [{ type: 'removeMember', targetIsActor: false }, true, false],
  [{ type: 'leaveList' }, false, true],
  [{ type: 'transferOwnership', targetIsActor: false }, true, false],
  [{ type: 'deleteList' }, true, false],
];

describe('can', () => {
  it.each(table)('%j: owner %s, member %s', (action, owner, member) => {
    expect(can('owner', action)).toBe(owner);
    expect(can('member', action)).toBe(member);
  });

  it.each(table.map(([action]) => action))('lets a non-member do nothing: %j', (action) => {
    expect(can(null, action)).toBe(false);
  });

  it('does not let the owner remove themselves (they delete the list or transfer it)', () => {
    expect(can('owner', { type: 'removeMember', targetIsActor: true })).toBe(false);
  });

  it('does not let the owner transfer the list to themselves', () => {
    expect(can('owner', { type: 'transferOwnership', targetIsActor: true })).toBe(false);
  });

  it('covers every action type in the table', () => {
    const types = new Set(table.map(([action]) => action.type));

    expect(types.size).toBe(14);
  });

  it('rejects an unknown role or action', () => {
    expect(can('viewer' as Role, { type: 'addItem' })).toBe(false);
    expect(can('owner', { type: 'archiveList' } as unknown as Action)).toBe(false);
  });
});
