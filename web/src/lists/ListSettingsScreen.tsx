import { can, LIST_NAME_MAX_LENGTH, validateListName } from '@lists/shared';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ApiProblem } from '../api/graphql';
import { saveFailedText } from '../first-run/name-problems';
import type { InvitesClient } from '../invites/invites';
import { InviteSomeone } from '../invites/InviteSomeone';
import { settingsCss } from '../settings/settings-css';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { TopBar } from '../ui/TopBar';
import { useSavedField } from '../ui/use-saved-field';
import { IconPicker } from './IconPicker';
import type { List, ListsClient } from './lists';
import { listsCss } from './lists-css';

type Loaded = { is: 'loading' | 'failed' | 'gone' } | { is: 'ready'; list: List };

const isGone = (error: unknown) => error instanceof ApiProblem && error.code === 'LIST_NOT_FOUND';

interface ListSettingsScreenProps {
  lists: ListsClient;
  invites: InvitesClient;
}

/** One list's settings (design/6-list-settings.png). */
export function ListSettingsScreen({ lists, invites }: ListSettingsScreenProps) {
  const { listId = '' } = useParams();
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    let left = false;
    const load = async () => {
      try {
        const list = (await lists.load()).find(({ id }) => id === listId);
        if (!left) setLoaded(list ? { is: 'ready', list } : { is: 'gone' });
      } catch {
        if (!left) setLoaded({ is: 'failed' });
      }
    };
    void load();
    return () => {
      left = true;
    };
  }, [lists, listId, attempt]);

  return (
    <div className="settings list-settings">
      <style>{settingsCss + listsCss}</style>
      <TopBar title="List settings" backTo={`/lists/${listId}`} backLabel="Back to the list" />
      <main aria-busy={loaded.is === 'loading'}>
        {loaded.is === 'failed' && (
          <>
            <p role="alert" className="note">
              This list could not be loaded. Check your connection.
            </p>
            <button
              type="button"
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
          <p className="note">You are not on this list any more, or it has been deleted.</p>
        )}
        {loaded.is === 'ready' && (
          <>
            <NameAndIcon
              lists={lists}
              list={loaded.list}
              onRenamed={(list) => {
                setLoaded({ is: 'ready', list });
              }}
              onGone={() => {
                setLoaded({ is: 'gone' });
              }}
            />
            <InviteSomeone
              invites={invites}
              list={loaded.list}
              onGone={() => {
                setLoaded({ is: 'gone' });
              }}
            />
            {can(loaded.list.role, { type: 'deleteList' }) && (
              <DeleteList lists={lists} list={loaded.list} />
            )}
          </>
        )}
      </main>
    </div>
  );
}

interface PartProps {
  lists: ListsClient;
  list: List;
}

interface NameAndIconProps extends PartProps {
  onRenamed: (list: List) => void;
  onGone: () => void;
}

function NameAndIcon({ lists, list, onRenamed, onGone }: NameAndIconProps) {
  const [icon, setIcon] = useState(list.icon);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [iconProblem, setIconProblem] = useState<string>();

  const name = useSavedField({
    value: list.name,
    validate: validateListName,
    maxLength: LIST_NAME_MAX_LENGTH,
    save: async (next) => {
      try {
        onRenamed(await lists.rename(list.id, next));
      } catch (error) {
        if (isGone(error)) onGone();
        throw error;
      }
    },
  });

  const pick = async (next: string) => {
    if (busy) return;
    setBusy(true);
    setIconProblem(undefined);
    setIcon(next);
    try {
      await lists.setIcon(list.id, next);
    } catch (error) {
      if (isGone(error)) onGone();
      setIcon(icon);
      setIconProblem(saveFailedText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form
        className="profile"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void name.saveIfChanged();
        }}
      >
        <button
          type="button"
          className="icon-button"
          aria-label="Change icon"
          aria-expanded={picking}
          onClick={() => {
            setPicking(!picking);
          }}
        >
          {icon}
        </button>
        <div className="field">
          <label htmlFor="list-name">List name</label>
          <input
            id="list-name"
            autoComplete="off"
            enterKeyHint="done"
            aria-describedby="list-name-problem"
            {...name.inputProps}
          />
        </div>
      </form>
      {name.problem && (
        <p id="list-name-problem" role="alert" className="note problem">
          {name.problem}
        </p>
      )}
      <p role="status" className="note">
        {name.saved ? 'Saved' : ''}
      </p>
      {picking && (
        <IconPicker
          icon={icon}
          onPick={(next) => {
            void pick(next);
          }}
        />
      )}
      {iconProblem && (
        <p role="alert" className="note problem">
          {iconProblem}
        </p>
      )}
    </>
  );
}

function DeleteList({ lists, list }: PartProps) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const remove = async () => {
    setAsking(false);
    setBusy(true);
    setProblem(undefined);
    try {
      await lists.remove(list.id);
    } catch (error) {
      if (!isGone(error)) {
        setProblem(saveFailedText(error));
        setBusy(false);
        return;
      }
    }
    await navigate('/', { replace: true });
  };

  return (
    <div className="actions">
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
      <button
        type="button"
        className="danger"
        disabled={busy}
        onClick={() => {
          setAsking(true);
        }}
      >
        Delete list
      </button>
      {asking && (
        <ConfirmDialog
          question={`Delete ${list.name}?`}
          detail={`Everything on it will be deleted${forWhom(list)}. This can't be undone.`}
          confirmLabel="Delete"
          onConfirm={() => {
            void remove();
          }}
          onCancel={() => {
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}

/** Only the owner can delete a list, so everyone else on it is a member. */
function forWhom({ members }: List): string {
  const others = members
    .filter(({ role }) => role !== 'owner')
    .map(({ displayName }) => displayName ?? 'someone new');
  if (others.length === 0) return '';
  return ` for ${new Intl.ListFormat('en-US').format(['you', ...others])}`;
}
