import { LIST_NAME_MAX_LENGTH, validateListName, type ListTheme } from '@lists/shared';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { ApiProblem } from '../api/graphql';
import { saveFailedText } from '../first-run/name-problems';
import type { InvitesClient } from '../invites/invites';
import { settingsCss } from '../settings/settings-css';
import { TopBar } from '../ui/TopBar';
import { useSavedField } from '../ui/use-saved-field';
import { IconPicker } from './IconPicker';
import type { List, ListsClient } from './lists';
import { ListActions } from './ListActions';
import { listsCss } from './lists-css';
import { Members } from './Members';
import { Notifications } from './Notifications';
import { ThemePicker } from './ThemePicker';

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

  const show = (list: List) => {
    setLoaded({ is: 'ready', list });
  };
  const reload = () => {
    setAttempt((before) => before + 1);
  };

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
                reload();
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
              onRenamed={show}
              onGone={() => {
                setLoaded({ is: 'gone' });
              }}
            />
            <Theme
              lists={lists}
              list={loaded.list}
              onGone={() => {
                setLoaded({ is: 'gone' });
              }}
            />
            <Members
              lists={lists}
              invites={invites}
              list={loaded.list}
              onChanged={show}
              onGone={() => {
                setLoaded({ is: 'gone' });
              }}
              onStale={reload}
            />
            <Notifications
              lists={lists}
              list={loaded.list}
              onGone={() => {
                setLoaded({ is: 'gone' });
              }}
            />
            <ListActions lists={lists} list={loaded.list} onChanged={show} onStale={reload} />
          </>
        )}
      </main>
    </div>
  );
}

interface NameAndIconProps {
  lists: ListsClient;
  list: List;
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

interface ThemeProps {
  lists: ListsClient;
  list: List;
  onGone: () => void;
}

/** The list's color, for everyone on it. Saved as soon as one is picked. */
function Theme({ lists, list, onGone }: ThemeProps) {
  const [theme, setTheme] = useState<ListTheme | null>(list.theme ?? null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const pick = async (next: ListTheme | null) => {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setTheme(next);
    try {
      await lists.setTheme(list.id, next);
    } catch (error) {
      if (isGone(error)) onGone();
      setTheme(theme);
      setProblem(saveFailedText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ThemePicker
        theme={theme}
        onPick={(next) => {
          void pick(next);
        }}
      />
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
    </>
  );
}
