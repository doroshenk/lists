import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { entryCss } from '../entry-css';
import { Avatars } from '../lists/Avatars';
import type { ListsClient } from '../lists/lists';
import { codeOf, inviteProblemText } from './invite-problems';
import type { InvitesClient, ReceivedInvite } from './invites';
import { invitesCss } from './invites-css';

type Loaded =
  { is: 'loading' | 'failed' | 'gone' } | { is: 'ready'; token: string; invite: ReceivedInvite };

interface InviteScreenProps {
  invites: InvitesClient;
  lists: ListsClient;
}

/** What an invite's link opens (design/7-accept-invite.png). */
export function InviteScreen({ invites, lists }: InviteScreenProps) {
  const { token = '' } = useParams();
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });
  const [attempt, setAttempt] = useState(1);
  // Another link may be opened while this one is on the screen.
  const loading = loaded.is === 'loading' || (loaded.is === 'ready' && loaded.token !== token);

  useEffect(() => {
    let left = false;
    const load = async () => {
      try {
        const invite = await invites.read(token);
        if (!left) setLoaded({ is: 'ready', token, invite });
      } catch (error) {
        if (!left) setLoaded({ is: codeOf(error) === 'INVITE_NOT_FOUND' ? 'gone' : 'failed' });
      }
    };
    void load();
    return () => {
      left = true;
    };
  }, [invites, token, attempt]);

  return (
    <div className="entry invite">
      <style>{entryCss + invitesCss}</style>
      <main aria-busy={loading}>
        {loaded.is === 'failed' && (
          <>
            <p role="alert" className="problem">
              This invite could not be loaded. Check your connection.
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setLoaded({ is: 'loading' });
                setAttempt(attempt + 1);
              }}
            >
              Try again
            </button>
          </>
        )}
        {loaded.is === 'gone' && (
          <>
            <div className="welcome">
              <h1>Invite not found</h1>
              <p>
                This invite no longer works. It may have expired, or been used already. Ask for a
                new one.
              </p>
            </div>
            <Link to="/" className="primary">
              Go to My Lists
            </Link>
          </>
        )}
        {loaded.is === 'ready' && !loading && (
          <Invite
            invites={invites}
            lists={lists}
            token={token}
            invite={loaded.invite}
            onGone={() => {
              setLoaded({ is: 'gone' });
            }}
            onAlreadyMember={() => {
              setLoaded({ ...loaded, invite: { ...loaded.invite, alreadyMember: true } });
            }}
          />
        )}
      </main>
    </div>
  );
}

interface InviteProps extends InviteScreenProps {
  token: string;
  invite: ReceivedInvite;
  onGone: () => void;
  onAlreadyMember: () => void;
}

function Invite({ invites, lists, token, invite, onGone, onAlreadyMember }: InviteProps) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const listPath = `/lists/${invite.listId}`;

  const join = async () => {
    try {
      await invites.accept(token);
    } catch (error) {
      if (codeOf(error) === 'INVITE_NOT_FOUND') {
        // They may have used it themselves, and not heard back.
        const mine = await lists.load();
        if (!mine.some(({ id }) => id === invite.listId)) {
          onGone();
          return;
        }
      } else if (codeOf(error) !== 'ALREADY_MEMBER') throw error;
    }
    await navigate(listPath, { replace: true });
  };

  const decline = async () => {
    try {
      await invites.decline(token);
    } catch (error) {
      if (codeOf(error) !== 'ALREADY_MEMBER') throw error;
      onAlreadyMember();
      return;
    }
    await navigate('/', { replace: true });
  };

  const answer = async (how: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await how();
    } catch (error) {
      setProblem(inviteProblemText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="welcome">
        <span className="icon" aria-hidden="true">
          {invite.icon}
        </span>
        <p>
          {invite.sentByName === null
            ? 'You are invited to'
            : `${invite.sentByName} invited you to`}
        </p>
        <h1>{invite.listName}</h1>
        <div className="about">
          <Avatars members={invite.members} />
          <p>
            {count(invite.activeCount, 'item')} · {count(invite.members.length, 'member')}
          </p>
        </div>
      </div>
      {problem && (
        <p role="alert" className="problem">
          {problem}
        </p>
      )}
      {invite.alreadyMember ? (
        <>
          <p className="hint">You are already on this list.</p>
          <Link to={listPath} replace className="primary">
            Open list
          </Link>
        </>
      ) : (
        <>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => {
              void answer(join);
            }}
          >
            Join list
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void answer(decline);
            }}
          >
            Decline
          </button>
          <p className="hint">
            This invite works once and expires {DATE.format(invite.expiresAt)}.
          </p>
        </>
      )}
    </>
  );
}

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

const count = (n: number, what: string): string => `${String(n)} ${what}${n === 1 ? '' : 's'}`;
