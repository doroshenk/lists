// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakePush } from './fake-push';
import type { PushClient, PushStatus } from './push';
import { PushBanner } from './PushBanner';
import { PushGate } from './PushGate';
import { PushSetting } from './PushSetting';

beforeEach(() => {
  localStorage.clear();
});
afterEach(cleanup);

const open = async (status: PushStatus, parts: Partial<PushClient> = {}) => {
  const push = fakePush(status, parts);
  render(
    <PushGate push={push}>
      <PushBanner />
      <dl>
        <PushSetting />
      </dl>
    </PushGate>,
  );
  await vi.waitFor(() => {
    expect(push.status).toHaveBeenCalled();
  });
  await Promise.resolve();
  return push;
};
const banner = () => screen.queryByRole('complementary', { name: 'Notifications' });
const tap = async (name: string, within = 0) => {
  const button = screen.getAllByRole('button', { name })[within];
  if (button) await userEvent.click(button);
};

describe('the banner', () => {
  it('turns notifications on, and goes', async () => {
    const push = await open('off');
    expect(await screen.findByRole('complementary', { name: 'Notifications' })).toBeVisible();
    await tap('Turn on');

    expect(push.turnOn).toHaveBeenCalledOnce();
    expect(banner()).toBeNull();
    expect(screen.getByText('On')).toBeInTheDocument();
  });

  it.each(['on', 'blocked', 'unavailable', 'not-installed'] as const)(
    'is not there when they are %s',
    async (status) => {
      await open(status);
      await screen.findByText('Push notifications');

      expect(banner()).toBeNull();
    },
  );

  it('stays away once put away', async () => {
    await open('off');
    await screen.findByRole('complementary', { name: 'Notifications' });
    await tap('Not now');
    expect(banner()).toBeNull();
    cleanup();
    await open('off');
    await screen.findByText('Push notifications');

    expect(banner()).toBeNull();
  });

  it('says if they could not be turned on', async () => {
    await open('off', { turnOn: vi.fn(() => Promise.reject(new ApiProblem('OFFLINE'))) });
    await screen.findByRole('complementary', { name: 'Notifications' });
    await tap('Turn on');

    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('No connection');
  });
});

describe('the setting', () => {
  it('turns them on and off', async () => {
    const push = await open('off');
    expect(await screen.findByText('Off')).toBeInTheDocument();
    await tap('Turn on', 1);
    expect(await screen.findByText('On')).toBeInTheDocument();
    await tap('Turn off');

    expect(await screen.findByText('Off')).toBeInTheDocument();
    expect(push.turnOff).toHaveBeenCalledOnce();
  });

  it.each([
    ['blocked', /your phone’s settings/],
    ['not-installed', /Home Screen/],
    ['unavailable', /does not support/],
  ] as const)('explains when they are %s', async (status, text) => {
    await open(status);

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Turn/ })).toBeNull();
  });
});
