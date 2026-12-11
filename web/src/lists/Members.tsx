import { can, initials } from '@lists/shared';
import { useCallback, useEffect, useState } from 'react';
import { useProfile } from '../first-run/profile-context';
import { InviteSomeone } from '../invites/InviteSomeone';
import type { InvitesClient, PendingInvite } from '../invites/invites';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { dayText } from '../ui/day-text';
import { nameOf, type List, type ListsClient, type Member } from './lists';
import { useListAction, type ListEvents } from './use-list-action';

interface MembersProps extends ListEvents {
  lists: ListsClient;
  invites: InvitesClient;
  list: List;
  onChanged: (list: List) => void;
}

/** Who is on a list, and the invites nobody has answered (design/6-list-settings.png). */
export function Members({ lists, invites, list, onChanged, onGone, onStale }: MembersProps) {
  const me = useProfile().id;
  const pending = usePending(invites, list.id);
  const [revoked, setRevoked] = useState<string[]>([]);
  const [removing, setRemoving] = useState<Member>();
  const { busy, problem, run } = useListAction({ onGone, onStale });

  const remove = (member: Member) =>
    run(async () => {
      await lists.removeMember(list.id, member.id);
      onChanged({ ...list, members: list.members.filter(({ id }) => id !== member.id) });
      // The invites they sent have gone with them.
      pending.reload();
    });

  const revoke = (inviteId: string) =>
    run(async () => {
      await invites.revoke(list.id, inviteId);
      setRevoked((before) => [...before, inviteId]);
    });

  return (
    <>
      <h2 id="members">Members</h2>
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
      <ul className="card members" aria-labelledby="members">
        {list.members.map((member) => (
          <li key={member.id}>
            <span className="avatar" aria-hidden="true">
              {member.displayName === null ? '?' : initials(member.displayName)}
            </span>
            <div className="about">
              <p>
                {nameOf(member)}
                {member.id === me && ' (you)'}
              </p>
              <p className="detail">
                {member.role === 'owner' ? 'Owner' : `Member since ${dayText(member.joinedAt)}`}
              </p>
            </div>
            {can(list.role, { type: 'removeMember', targetIsActor: member.id === me }) && (
              <button
                type="button"
                className="danger"
                aria-label={`Remove ${nameOf(member)}`}
                disabled={busy}
                onClick={() => {
                  setRemoving(member);
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
        {pending.invites
          .filter(({ id }) => !revoked.includes(id))
          .map(({ id, sentByName, sentByMe, expiresAt }) => (
            <li key={id}>
              <span className="avatar link-icon">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" />
                </svg>
              </span>
              <div className="about">
                <p>Pending invite link</p>
                <p className="detail">
                  {sentByName === null
                    ? `Expires ${dayText(expiresAt)}`
                    : `Sent by ${sentByName} · expires ${dayText(expiresAt)}`}
                </p>
              </div>
              {can(list.role, { type: 'revokeInvite', sentByActor: sentByMe }) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void revoke(id);
                  }}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
      </ul>
      {pending.failed && (
        <div className="pending-failed">
          <p className="note">Pending invites could not be loaded.</p>
          <button type="button" onClick={pending.reload}>
            Try again
          </button>
        </div>
      )}
      <InviteSomeone
        invites={invites}
        list={list}
        revoked={revoked}
        onInvited={pending.reload}
        onGone={onGone}
      />
      {removing && (
        <ConfirmDialog
          question={`Remove ${nameOf(removing)}?`}
          detail="They will lose this list, and invites they sent will stop working. What they added stays on it."
          confirmLabel="Remove"
          onConfirm={() => {
            setRemoving(undefined);
            void remove(removing);
          }}
          onCancel={() => {
            setRemoving(undefined);
          }}
        />
      )}
    </>
  );
}

/** The invites to a list that nobody has answered. */
function usePending(client: InvitesClient, listId: string) {
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    let left = false;
    const load = async () => {
      try {
        const loaded = await client.pending(listId);
        if (left) return;
        setInvites(loaded);
        setFailed(false);
      } catch {
        if (!left) setFailed(true);
      }
    };
    void load();
    return () => {
      left = true;
    };
  }, [client, listId, attempt]);

  const reload = useCallback(() => {
    setAttempt((before) => before + 1);
  }, []);
  return { invites, failed, reload };
}
