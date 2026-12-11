import { initials } from '@lists/shared';
import type { Member } from './lists';

const ROOM_FOR = 3;

/** The initials of the people on a list. */
export function Avatars({ members }: { members: Member[] }) {
  const names = members.map(({ displayName }) => displayName ?? 'someone new');
  const shown = members.length > ROOM_FOR ? members.slice(0, ROOM_FOR - 1) : members;
  const more = members.length - shown.length;

  return (
    <div
      className="avatars"
      role="img"
      aria-label={names.length > 1 ? `Shared by ${names.join(', ')}` : `Only ${names.join('')}`}
    >
      {shown.map(({ id, displayName }) => (
        <span key={id}>{displayName === null ? '?' : initials(displayName)}</span>
      ))}
      {more > 0 && <span>+{more}</span>}
    </div>
  );
}
