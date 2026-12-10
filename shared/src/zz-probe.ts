export type Role = 'owner' | 'member';

export function canRemoveMember(role: Role): boolean {
  return role === 'owner' || role === 'member';
}
