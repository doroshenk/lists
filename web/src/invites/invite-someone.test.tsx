// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { GROCERIES } from '../lists/fake-lists';
import { fakeInvites } from './fake-invites';
import type { InvitesClient } from './invites';
import { InviteSomeone } from './InviteSomeone';

const LINK = `${location.origin}/i/the-token`;
const share = vi.fn<(data: ShareData) => Promise<void>>();
const set = (name: string, value: unknown) => {
  Object.defineProperty(navigator, name, { value, configurable: true });
};
beforeEach(() => {
  share.mockReset().mockResolvedValue();
  set('share', share);
});
afterEach(cleanup);

const open = (parts: Partial<InvitesClient> = {}) => {
  const user = userEvent.setup();
  const invites = fakeInvites(parts);
  const onGone = vi.fn();
  const onInvited = vi.fn();
  const withRevoked = (revoked: string[]) => (
    <InviteSomeone {...{ invites, onGone, onInvited, revoked }} list={GROCERIES} />
  );
  const { rerender } = render(withRevoked([]));
  const revoke = (id: string) => {
    rerender(withRevoked([id]));
  };
  const press = (name: string) => user.click(screen.getByRole('button', { name }));
  return { ...invites, revoke, onGone, onInvited, invite: () => press('Invite someone'), press };
};
const link = () => screen.queryByLabelText('Invite link');
const fails = (code: string) => () => Promise.reject(new ApiProblem(code));

describe('inviting someone', () => {
  it('opens the share sheet with a new link', async () => {
    const { create, invite } = open();
    expect(screen.getByText('Each link works once and expires in 7 days.')).toBeInTheDocument();
    await invite();

    expect(create).toHaveBeenCalledExactlyOnceWith(GROCERIES.id);
    expect(share).toHaveBeenCalledExactlyOnceWith({
      text: 'Join "Groceries" on Lists',
      url: LINK,
    });
    expect(await screen.findByText('Invite shared.')).toBeInTheDocument();
    expect(link()).toBeNull();
  });

  it('makes a new link for each person', async () => {
    const { create, invite } = open();
    await invite();
    await invite();

    expect(create).toHaveBeenCalledTimes(2);
  });

  it('keeps the link when the share sheet is closed, to share or copy later', async () => {
    share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    const { create, invite } = open();
    await invite();
    expect(link()).toHaveValue(LINK);
    await invite();

    expect(create).toHaveBeenCalledOnce();
    expect(share).toHaveBeenCalledTimes(2);
    expect(link()).toBeNull();
  });

  it('shows the link when there is no share sheet', async () => {
    set('share', undefined);
    const { invite, press } = open();
    await invite();
    expect(link()).toHaveValue(LINK);
    await press('Copy link');

    expect(await navigator.clipboard.readText()).toBe(LINK);
    expect(await screen.findByText('Link copied.')).toBeInTheDocument();
  });

  it('makes a new link once the last one has been copied', async () => {
    set('share', undefined);
    const { create, invite, press } = open();
    await invite();
    await press('Copy link');
    await invite();

    expect(create).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Link copied.')).toBeNull();
  });

  it('says when there is a new invite', async () => {
    const { invite, onInvited } = open();
    await invite();

    expect(onInvited).toHaveBeenCalledOnce();
  });

  it('forgets the link if it is revoked', async () => {
    set('share', undefined);
    const { create, invite, revoke } = open();
    await invite();
    revoke('another-invite');
    expect(link()).toBeInTheDocument();
    revoke('invite-2');
    expect(link()).toBeNull();
    await invite();

    expect(create).toHaveBeenCalledTimes(2);
  });

  it('selects the link when it cannot copy it', async () => {
    set('share', undefined);
    const { invite, press } = open();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'));
    await invite();
    await press('Copy link');

    expect(await screen.findByText('Copy the link above.')).toBeInTheDocument();
    expect(link()).toHaveFocus();
  });

  it.each([
    ['OFFLINE', 'No connection'],
    ['TOO_MANY_MEMBERS', 'This list is full'],
  ])('explains when it fails (%s)', async (code, message) => {
    const { invite } = open({ create: fails(code) });
    await invite();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Invite someone' })).toBeEnabled();
  });

  it('says so when they have been taken off the list', async () => {
    const { invite, onGone } = open({ create: fails('LIST_NOT_FOUND') });
    await invite();

    expect(onGone).toHaveBeenCalledOnce();
  });
});
