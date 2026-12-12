import { vi } from 'vitest';
import type { PushClient, PushStatus } from './push';

/** A push client for tests, on a phone where they can be turned on. */
export function fakePush(status: PushStatus, parts: Partial<PushClient> = {}): PushClient {
  return {
    status: vi.fn<PushClient['status']>(() => Promise.resolve(status)),
    turnOn: vi.fn<PushClient['turnOn']>(() => Promise.resolve('on')),
    turnOff: vi.fn<PushClient['turnOff']>(() => Promise.resolve()),
    forget: vi.fn<PushClient['forget']>(() => Promise.resolve()),
    ...parts,
  };
}
