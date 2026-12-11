import { useState } from 'react';
import { saveFailedText } from '../first-run/name-problems';
import { usePush } from './push-context';

/** For a button that turns push notifications on or off. */
export function usePushSwitch() {
  const { status, turnOn, turnOff } = usePush();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(saveFailedText(error));
    }
    setBusy(false);
  };
  return {
    status,
    busy,
    problem,
    turnOn: () => void run(turnOn),
    turnOff: () => void run(turnOff),
  };
}
