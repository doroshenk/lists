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
  [{ type: 'changeListTheme' }, true, true],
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
    // Adding an action type to Action without listing it here fails to compile.
    const everyType = {
      addItem: true,
      editItem: true,
      checkItem: true,
      starItem: true,
      deleteItem: true,
      clearChecked: true,
      renameList: true,
      changeListIcon: true,
      changeListTheme: true,
      invite: true,
      revokeInvite: true,
      removeMember: true,
      leaveList: true,
      transferOwnership: true,
      deleteList: true,
    } satisfies Record<Action['type'], true>;

    expect(new Set(table.map(([action]) => action.type))).toEqual(new Set(Object.keys(everyType)));
  });

  it('rejects an unknown role or action', () => {
    expect(can('viewer' as Role, { type: 'addItem' })).toBe(false);
    expect(can('owner', { type: 'archiveList' } as unknown as Action)).toBe(false);
  });
});
