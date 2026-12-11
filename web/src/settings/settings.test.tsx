// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { AuthProblem } from '../auth/client';
import { SessionContext, type Session } from '../auth/session-context';
import { isInstalled } from '../first-run/phone';
import { ProfileContext, type ProfileInApp } from '../first-run/profile-context';
import { fakePush } from '../push/fake-push';
import { PushGate } from '../push/PushGate';
import { SettingsScreen } from './SettingsScreen';

vi.mock('../first-run/phone', () => ({ isInstalled: vi.fn() }));

beforeEach(() => {
  // In case jsdom cannot show dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.mocked(isInstalled).mockReturnValue(false);
});
afterEach(cleanup);

const open = (parts: Partial<ProfileInApp & Session> = {}, push = fakePush('unavailable')) => {
  const all = {
    id: 'u1',
    displayName: 'Alex Smith',
    save: vi.fn(() => Promise.resolve()),
    deleteAccount: vi.fn(() => Promise.resolve()),
    signedInWith: 'google' as const,
    signOut: vi.fn(() => Promise.resolve()),
    ...parts,
  };
  render(
    <MemoryRouter>
      <SessionContext value={all}>
        <ProfileContext value={all}>
          <PushGate push={push}>
            <SettingsScreen />
          </PushGate>
        </ProfileContext>
      </SessionContext>
    </MemoryRouter>,
  );
  return all;
};
const nameField = () => screen.getByLabelText('Display name');
const changeName = async (name: string, finish = '{Enter}') => {
  await userEvent.clear(nameField());
  await userEvent.type(nameField(), `${name}${finish}`);
};

describe('display name', () => {
  it('starts as it is', () => {
    open();

    expect(nameField()).toHaveValue('Alex Smith');
    expect(screen.getByText('AS')).toBeInTheDocument();
  });

  it('is saved on Enter', async () => {
    const { save } = open();
    await changeName(' Sam ');

    expect(save).toHaveBeenCalledExactlyOnceWith('Sam');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(nameField()).toHaveValue('Sam');
  });

  it('is saved on leaving the field', async () => {
    const { save } = open();
    await changeName('Sam', '');
    expect(save).not.toHaveBeenCalled();
    await userEvent.tab();

    expect(save).toHaveBeenCalledExactlyOnceWith('Sam');
  });

  it('is not saved unless it changed', async () => {
    const { save } = open();
    await userEvent.click(nameField());
    await userEvent.tab();

    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('follows a name changed on another phone, rather than putting the old one back', async () => {
    const save = vi.fn(() => Promise.resolve());
    const session = { signedInWith: undefined, signOut: () => Promise.resolve() };
    const withName = (displayName: string) => (
      <MemoryRouter>
        <SessionContext value={session}>
          <ProfileContext value={{ id: 'u1', displayName, save, deleteAccount: save }}>
            <SettingsScreen />
          </ProfileContext>
        </SessionContext>
      </MemoryRouter>
    );
    const { rerender } = render(withName('Alex'));
    await userEvent.click(nameField());
    rerender(withName('Alexandra'));
    expect(nameField()).toHaveValue('Alexandra');
    await userEvent.tab();

    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    [' ', 'Enter a name'],
    ['a'.repeat(31), '30 characters or fewer'],
  ])('cannot be %j', async (name, message) => {
    const { save } = open();
    await changeName(name);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(nameField()).toBeInvalid();
    expect(save).not.toHaveBeenCalled();
  });

  it('can be saved again after no signal', async () => {
    const save = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockResolvedValue();
    open({ save });
    await changeName('Sam');
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');

    await userEvent.type(nameField(), '{Enter}');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('about this account and phone', () => {
  it.each([
    ['google', 'Signed in with Google'],
    ['code', 'Signed in with an emailed code'],
  ] as const)('says how they signed in (%s)', (signedInWith, text) => {
    open({ signedInWith });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('does not guess how they signed in', () => {
    open({ signedInWith: undefined });

    expect(screen.queryByText(/Signed in with/)).toBeNull();
  });

  it('says where to mute a list', () => {
    open();

    expect(screen.getByText('Mute a single list from its List settings.')).toBeInTheDocument();
  });

  it('says whether the phone gets push notifications', async () => {
    open({}, fakePush('on'));

    expect(await screen.findByText('Push notifications')).toBeInTheDocument();
    expect(await screen.findByText('On')).toBeInTheDocument();
  });

  it.each([
    [true, 'Installed'],
    [false, 'Not installed'],
  ])('says whether the app is installed (%s)', (installed, text) => {
    vi.mocked(isInstalled).mockReturnValue(installed);
    open();

    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe('sign out', () => {
  it('stops push notifications first, as the next person here may be someone else', async () => {
    const push = fakePush('on');
    const { signOut } = open({}, push);
    await screen.findByText('On');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(push.turnOff).toHaveBeenCalledOnce();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('starts them again if it fails', async () => {
    const push = fakePush('on');
    open({ signOut: () => Promise.reject(new AuthProblem('unknown')) }, push);
    await screen.findByText('On');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('alert');

    expect(push.turnOn).toHaveBeenCalledOnce();
  });

  it('signs out once', async () => {
    const { signOut } = open({ signOut: vi.fn(() => new Promise<void>(() => undefined)) });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(signOut).toHaveBeenCalledOnce();
  });

  it.each([
    ['offline', 'No connection'],
    ['unknown', 'Something went wrong'],
  ] as const)('explains %s', async (kind, text) => {
    open({ signOut: () => Promise.reject(new AuthProblem(kind)) });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });
});

describe('delete account', () => {
  const ask = () => userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  const confirm = () => userEvent.click(screen.getByRole('button', { name: 'Delete' }));

  it('asks first', async () => {
    const { deleteAccount } = open();
    await ask();
    expect(screen.getByRole('dialog', { name: 'Delete your account?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('deletes the account, then signs out', async () => {
    const push = fakePush('on');
    const { deleteAccount, signOut } = open({}, push);
    await screen.findByText('On');
    await ask();
    await confirm();

    expect(deleteAccount).toHaveBeenCalledOnce();
    expect(push.turnOff).toHaveBeenCalledOnce();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('leaves them signed in if it could not be deleted', async () => {
    const { signOut } = open({
      deleteAccount: () => Promise.reject(new ApiProblem('OFFLINE')),
    });
    await ask();
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeEnabled();
  });
});
