/**
 * Who may do what on a list: the permissions table in docs/plan.md. Every member is a full editor
 * of items; only the owner can remove people, transfer or delete the list. There is no read-only
 * role. The server checks this on every operation; the app uses it only to hide what would fail.
 */
export type Role = 'owner' | 'member';

export type Action =
  | { type: 'addItem' }
  | { type: 'editItem' }
  | { type: 'checkItem' }
  | { type: 'starItem' }
  | { type: 'deleteItem' }
  | { type: 'clearChecked' }
  | { type: 'renameList' }
  | { type: 'changeListIcon' }
  | { type: 'changeListTheme' }
  | { type: 'invite' }
  /** The owner can revoke any invite; a member only the ones they sent. */
  | { type: 'revokeInvite'; sentByActor: boolean }
  | { type: 'removeMember'; targetIsActor: boolean }
  /** The owner cannot leave: they delete the list or transfer it first. */
  | { type: 'leaveList' }
  | { type: 'transferOwnership'; targetIsActor: boolean }
  | { type: 'deleteList' };

/** `role` is null when the actor is not a member of the list, which allows nothing. */
export function can(role: Role | null, action: Action): boolean {
  if (role !== 'owner' && role !== 'member') return false;
  const owner = role === 'owner';

  switch (action.type) {
    case 'addItem':
    case 'editItem':
    case 'checkItem':
    case 'starItem':
    case 'deleteItem':
    case 'clearChecked':
    case 'renameList':
    case 'changeListIcon':
    case 'changeListTheme':
    case 'invite':
      return true;
    case 'revokeInvite':
      return owner || action.sentByActor;
    case 'removeMember':
    case 'transferOwnership':
      return owner && !action.targetIsActor;
    case 'leaveList':
      return !owner;
    case 'deleteList':
      return owner;
    default: {
      // Adding an action type without a case above fails to compile here.
      action satisfies never;
      return false;
    }
  }
}
