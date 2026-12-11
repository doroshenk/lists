import { can } from '@lists/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useProfile } from '../first-run/profile-context';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { nameOf, type List, type ListsClient, type Member } from './lists';
import { useListAction, type ListEvents } from './use-list-action';

interface ListActionsProps {
  lists: ListsClient;
  list: List;
  onChanged: (list: List) => void;
  onStale: () => void;
}

type Asking = { to: 'delete' | 'leave' } | { to: 'transfer'; member: Member };

/** Giving a list away, leaving it and deleting it. */
export function ListActions({ lists, list, onChanged, onStale }: ListActionsProps) {
  const navigate = useNavigate();
  const me = useProfile().id;
  const [asking, setAsking] = useState<Asking>();
  const [choosing, setChoosing] = useState(false);

  const goHome: ListEvents['onGone'] = () => {
    void navigate('/', { replace: true });
  };
  const { busy, problem, run } = useListAction({ onGone: goHome, onStale });

  const others = list.members.filter(({ id }) =>
    can(list.role, { type: 'transferOwnership', targetIsActor: id === me }),
  );

  const confirmed = (what: Asking) =>
    run(async () => {
      switch (what.to) {
        case 'delete':
          await lists.remove(list.id);
          goHome();
          break;
        case 'leave':
          await lists.leave(list.id);
          goHome();
          break;
        case 'transfer':
          onChanged(await lists.transfer(list.id, what.member.id));
          break;
      }
    });

  return (
    <div className="actions">
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
      {others.length > 0 && (
        <button
          type="button"
          aria-expanded={choosing}
          disabled={busy}
          onClick={() => {
            setChoosing(!choosing);
          }}
        >
          Transfer ownership
        </button>
      )}
      {choosing &&
        others.map((member) => (
          <button
            key={member.id}
            type="button"
            className="choice"
            disabled={busy}
            onClick={() => {
              setAsking({ to: 'transfer', member });
            }}
          >
            Make {nameOf(member)} the owner
          </button>
        ))}
      {can(list.role, { type: 'leaveList' }) && (
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => {
            setAsking({ to: 'leave' });
          }}
        >
          Leave list
        </button>
      )}
      {can(list.role, { type: 'deleteList' }) && (
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => {
            setAsking({ to: 'delete' });
          }}
        >
          Delete list
        </button>
      )}
      {asking && (
        <ConfirmDialog
          {...wordsFor(asking, list)}
          onConfirm={() => {
            setAsking(undefined);
            void confirmed(asking);
          }}
          onCancel={() => {
            setAsking(undefined);
          }}
        />
      )}
    </div>
  );
}

function wordsFor(asking: Asking, list: List) {
  switch (asking.to) {
    case 'delete':
      return {
        question: `Delete ${list.name}?`,
        detail: `Everything on it will be deleted${forWhom(list)}. This can't be undone.`,
        confirmLabel: 'Delete',
      };
    case 'leave':
      return {
        question: `Leave ${list.name}?`,
        detail: 'You will need a new invite to come back.',
        confirmLabel: 'Leave',
      };
    case 'transfer':
      return {
        question: `Make ${nameOf(asking.member)} the owner?`,
        detail: 'You will stay on the list as a member. Only the new owner can give it back.',
        confirmLabel: 'Transfer',
      };
  }
}

/** Only the owner can delete a list, so everyone else on it is a member. */
function forWhom({ members }: List): string {
  const others = members
    .filter(({ role }) => role !== 'owner')
    .map(({ displayName }) => displayName ?? 'someone new');
  if (others.length === 0) return '';
  return ` for ${new Intl.ListFormat('en-US').format(['you', ...others])}`;
}
