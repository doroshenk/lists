/**
 * Whether this phone gets push notifications. They are `blocked` in the phone's own settings,
 * `unavailable` if the browser has no such thing, and `not-installed` on an iPhone, which has them
 * only for apps on the Home Screen.
 */
export type PushStatus = 'on' | 'off' | 'blocked' | 'unavailable' | 'not-installed';

export interface PushClient {
  status: () => Promise<PushStatus>;
  /** Call it as soon as something is tapped, as it may ask for permission. */
  turnOn: () => Promise<PushStatus>;
  turnOff: () => Promise<void>;
}
