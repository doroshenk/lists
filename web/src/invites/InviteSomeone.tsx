import { useRef, useState } from 'react';
import type { List } from '../lists/lists';
import { codeOf, inviteProblemText } from './invite-problems';
import { inviteLink, type InvitesClient } from './invites';

interface InviteSomeoneProps {
  invites: InvitesClient;
  list: List;
  /** The ids of invites revoked since the screen opened. */
  revoked: string[];
  onInvited: () => void;
  onGone: () => void;
}

/** A button that shares a link to a list (design/6-list-settings.png). */
export function InviteSomeone({ invites, list, revoked, onInvited, onGone }: InviteSomeoneProps) {
  // Shown when it was not shared, so that it can be copied instead.
  const [unshared, setUnshared] = useState<{ id: string; url: string }>();
  const link = unshared && !revoked.includes(unshared.id) ? unshared : undefined;
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState<string>();
  const linkInput = useRef<HTMLInputElement>(null);

  const invite = async () => {
    setBusy(true);
    setSaid('');
    setProblem(undefined);
    try {
      // Each person needs their own link, but one nobody has been given is as good as new.
      let next = copied ? undefined : link;
      if (!next) {
        const { id, token } = await invites.create(list.id);
        next = { id, url: inviteLink(token) };
        onInvited();
      }
      setCopied(false);
      const shared = await share({ text: `Join "${list.name}" on Lists`, url: next.url });
      setUnshared(shared ? undefined : next);
      if (shared) setSaid('Invite shared.');
    } catch (error) {
      if (codeOf(error) === 'LIST_NOT_FOUND') onGone();
      else setProblem(inviteProblemText(error));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (url: string) => {
    setCopied(true);
    try {
      await navigator.clipboard.writeText(url);
      setSaid('Link copied.');
    } catch {
      linkInput.current?.select();
      linkInput.current?.focus();
      setSaid('Copy the link above.');
    }
  };

  return (
    <div className="invite">
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => {
          void invite();
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 15V3M8 7l4-4 4 4M4 13v8h16v-8" />
        </svg>
        Invite someone
      </button>
      {link && (
        <div className="link">
          <div className="field">
            <label htmlFor="invite-link">Invite link</label>
            <input
              id="invite-link"
              ref={linkInput}
              readOnly
              value={link.url}
              onFocus={(event) => {
                event.target.select();
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              void copy(link.url);
            }}
          >
            Copy link
          </button>
        </div>
      )}
      <p role="status" className="note">
        {said}
      </p>
      <p className="note">Each link works once and expires in 7 days.</p>
    </div>
  );
}

/** Opens the phone's share sheet. False if there is none, or it was closed without sharing. */
async function share(data: ShareData): Promise<boolean> {
  // Not every browser has one.
  const { share: open } = navigator as { share?: typeof navigator.share };
  if (!open) return false;
  try {
    await open.call(navigator, data);
    return true;
  } catch {
    return false;
  }
}
