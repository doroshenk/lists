import { createContext, use } from 'react';
import type { PushStatus } from './push';

/** What screens can do about push notifications. */
export interface PushInApp {
  /** Not known at first. */
  status: PushStatus | undefined;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
}

export const PushContext = createContext<PushInApp>({
  status: undefined,
  turnOn: () => Promise.resolve(),
  turnOff: () => Promise.resolve(),
});

export const usePush = (): PushInApp => use(PushContext);
