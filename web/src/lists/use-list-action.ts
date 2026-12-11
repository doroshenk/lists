import { useState } from 'react';
import { ApiProblem } from '../api/graphql';
import { saveFailedText } from '../first-run/name-problems';

export interface ListEvents {
  /** They are not on the list any more, or it has been deleted. */
  onGone: () => void;
  /** Someone has changed who is on the list, or who owns it. */
  onStale: () => void;
}

const STALE = ['NOT_ALLOWED', 'MEMBER_NOT_FOUND'];

/** Does one thing to a list at a time, keeping what to say if it fails. */
export function useListAction({ onGone, onStale }: ListEvents) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
    } catch (error) {
      const code = error instanceof ApiProblem ? error.code : '';
      if (code === 'LIST_NOT_FOUND') onGone();
      else if (STALE.includes(code)) {
        setProblem('This list has changed, so that was not possible.');
        onStale();
      } else setProblem(saveFailedText(error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, run };
}
