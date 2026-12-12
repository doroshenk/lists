import { useEffect, useState, type ReactNode } from 'react';
import type { PushClient, PushStatus } from './push';
import { PushContext } from './push-context';

/** Lets the screens in it see whether this phone gets push notifications, and change that. */
export function PushGate({ push, children }: { push: PushClient; children: ReactNode }) {
  const [status, setStatus] = useState<PushStatus>();

  useEffect(() => {
    let left = false;
    push.status().then(
      (now) => {
        if (!left) setStatus(now);
      },
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [push]);

  const inApp = {
    status,
    turnOn: async () => {
      setStatus(await push.turnOn());
    },
    turnOff: async () => {
      await push.turnOff();
      setStatus('off');
    },
    forget: () => push.forget(),
  };
  return <PushContext value={inApp}>{children}</PushContext>;
}
