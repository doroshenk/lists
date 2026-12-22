import { LIST_NAME_MAX_LENGTH, validateListName, type ListTheme } from '@lists/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiProblem } from '../api/graphql';
import { invalidNameText } from '../first-run/name-problems';
import { TopBar } from '../ui/TopBar';
import { IconPicker } from './IconPicker';
import { LIST_ICONS } from './icons';
import type { ListsClient, NewList } from './lists';
import { listsCss } from './lists-css';
import { ThemePicker } from './ThemePicker';

export function NewListScreen({ lists }: { lists: ListsClient }) {
  const navigate = useNavigate();
  const [list, setList] = useState<NewList>(() => ({
    id: crypto.randomUUID(),
    name: '',
    icon: LIST_ICONS[0].icon,
    theme: null,
  }));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; badName: boolean }>();

  // If the list was sent but no answer came, the API may have it, and would keep it as it was. So
  // a changed one is a new list.
  const change = (changes: { name?: string; icon?: string; theme?: ListTheme | null }) => {
    setList({ ...list, ...changes, id: crypto.randomUUID() });
  };

  const create = async () => {
    const result = validateListName(list.name);
    if (!result.ok) {
      const text = invalidNameText(result.error, LIST_NAME_MAX_LENGTH);
      setProblem({ text, badName: true });
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      const { id } = await lists.create({ ...list, name: result.name });
      await navigate(`/lists/${id}`, { replace: true });
    } catch (error) {
      setProblem({ text: failedText(error), badName: false });
      setBusy(false);
    }
  };

  return (
    <div className="new-list">
      <style>{listsCss}</style>
      <TopBar title="New list" backTo="/" backLabel="Back to My Lists" />
      <main>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void create();
          }}
        >
          <label htmlFor="list-name">Name</label>
          <input
            id="list-name"
            autoComplete="off"
            enterKeyHint="done"
            value={list.name}
            readOnly={busy}
            aria-invalid={problem?.badName ?? false}
            aria-describedby="new-list-problem"
            onChange={(event) => {
              change({ name: event.target.value });
            }}
          />
          <IconPicker
            icon={list.icon}
            onPick={(icon) => {
              if (!busy) change({ icon });
            }}
          />
          <ThemePicker
            theme={list.theme}
            onPick={(theme) => {
              if (!busy) change({ theme });
            }}
          />
          <div className="bottom">
            {problem && (
              <p id="new-list-problem" role="alert" className="problem">
                {problem.text}
              </p>
            )}
            <button type="submit" className="primary" disabled={busy}>
              Create list
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}

function failedText(error: unknown): string {
  const code = error instanceof ApiProblem ? error.code : 'UNKNOWN';
  if (code === 'OFFLINE') return 'No connection. Try again when you have a signal.';
  if (code === 'TOO_MANY_LISTS') return 'You are on 50 lists, which is the most you can have.';
  return 'Something went wrong. Try again.';
}
