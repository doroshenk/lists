// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import indexHtml from '../index.html?raw';
import { fakeAdmin } from './admin/fake-admin';
import { AppRoutes } from './App';
import type { AuthClient } from './auth/client';
import { fakeAuth } from './auth/fake-client';
import { fakeProfile } from './first-run/fake-profile';
import { fakeInvites } from './invites/fake-invites';
import { fakePhotos } from './photos/fake-photos';
import { fakePush } from './push/fake-push';
import { fakeLive } from './live/fake-live';
import { fakeItems } from './items/fake-items';
import { fakeLists, GROCERIES } from './lists/fake-lists';
import { openStore } from './store/store';
import { emptyPhone } from './sync/with-sync';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
afterEach(async () => {
  cleanup();
  await emptyPhone();
  localStorage.clear();
});

const renderAt = async (path: string, parts: Partial<AuthClient> = {}) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes
        auth={fakeAuth({ start: () => Promise.resolve('signed-in'), ...parts })}
        profile={fakeProfile()}
        lists={fakeLists()}
        items={fakeItems()}
        photos={fakePhotos()}
        invites={fakeInvites()}
        live={fakeLive()}
        push={fakePush('off')}
        admin={fakeAdmin()}
      />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 1 });
};

describe('app shell', () => {
  it('shows My Lists at the root', async () => {
    await renderAt('/');

    expect(screen.getByRole('heading', { level: 1, name: 'My Lists' })).toBeInTheDocument();
  });

  it('offers push notifications at the root', async () => {
    await renderAt('/');

    expect(await screen.findByRole('complementary', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('leads to a new list', async () => {
    await renderAt('/');
    await userEvent.click(screen.getByRole('link', { name: 'New list' }));

    expect(screen.getByRole('heading', { level: 1, name: 'New list' })).toBeInTheDocument();
  });

  it('opens a list', async () => {
    await renderAt('/');
    await userEvent.click(await screen.findByRole('link', { name: /Groceries/ }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Groceries' })).toBeInTheDocument();
  });

  it("opens a list's settings", async () => {
    await renderAt(`/lists/${GROCERIES.id}`);
    await userEvent.click(await screen.findByRole('link', { name: 'List settings' }));

    expect(await screen.findByLabelText('List name')).toHaveValue('Groceries');
  });

  it('shows a way home from an unknown address', async () => {
    await renderAt('/no-such-page');

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to My Lists' })).toHaveAttribute('href', '/');
  });

  it('hides the admin page from anyone who is not an admin', async () => {
    await renderAt('/admin');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it("hides a person's photos from anyone who is not an admin", async () => {
    await renderAt('/admin/people/sam/photos');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('puts the theme on the page', async () => {
    await renderAt('/');

    expect(document.querySelector('style[data-theme]')?.textContent).toContain(
      'prefers-color-scheme: dark',
    );
  });

  it.each(['/', '/new', '/settings', '/no-such-page'])('shows the logo at %s', async (path) => {
    await renderAt(path);

    expect(screen.getByRole('img', { name: 'Lists' })).toHaveAttribute('src', '/logo.svg');
  });

  it('goes to Settings and back', async () => {
    await renderAt('/');
    await userEvent.click(screen.getByRole('link', { name: 'Settings' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Back to My Lists' }));
    expect(screen.getByRole('heading', { level: 1, name: 'My Lists' })).toBeInTheDocument();
  });

  it('signs out, and starts at My Lists the next time', async () => {
    await renderAt('/settings');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    const email = await screen.findByLabelText('Email');
    expect(localStorage.getItem('lists-profile')).toBeNull();
    await userEvent.type(email, 'alex@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await screen.findByLabelText('Code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'My Lists' })).toBeInTheDocument();
  });

  it('asks the browser to keep what is on the phone', async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    const storage = { persisted: () => Promise.resolve(false), persist };
    Object.defineProperty(navigator, 'storage', { value: storage, configurable: true });
    await renderAt('/');
    Reflect.deleteProperty(navigator, 'storage');

    expect(persist).toHaveBeenCalled();
  });

  it('has instructions for putting it on the home screen', async () => {
    await renderAt('/install');

    expect(
      screen.getByRole('heading', { name: 'Add Lists to your Home Screen' }),
    ).toBeInTheDocument();
  });

  it('keeps nothing on the phone after signing out', async () => {
    await renderAt(`/lists/${GROCERIES.id}`);
    await screen.findByRole('heading', { name: 'Groceries' });
    cleanup();
    await renderAt('/settings');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByLabelText('Email');

    await waitFor(async () => {
      expect((await indexedDB.databases()).map(({ name }) => name)).not.toContain('lists-u1');
    });
  });

  it('keeps nothing after signing out leaves the page', async () => {
    await openStore('u1').saveLists([GROCERIES]);
    localStorage.setItem('lists-to-erase', 'u1');
    await renderAt('/', { start: () => Promise.resolve('signed-out') });

    await waitFor(async () => {
      expect((await indexedDB.databases()).map(({ name }) => name)).not.toContain('lists-u1');
    });
    expect(localStorage.getItem('lists-to-erase')).toBeNull();
  });

  it('keeps what is on the phone when a session runs out, for when they are back', async () => {
    await renderAt(`/lists/${GROCERIES.id}`);
    await screen.findByRole('heading', { name: 'Groceries' });
    cleanup();
    await renderAt('/', { start: () => Promise.resolve('signed-out') });

    const store = openStore('u1');
    expect(await store.lists()).toEqual([GROCERIES]);
    store.close();
  });

  it('still opens with no signal after a sign-out that failed', async () => {
    const signOut = (onLeaving: () => () => void) => {
      onLeaving()();
      return Promise.reject(new Error('failed'));
    };
    await renderAt('/settings', { signOut });
    const before = localStorage.getItem('lists-profile');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(before).toContain('Alex');
    expect(localStorage.getItem('lists-profile')).toBe(before);
  });

  it('shows an invite to someone who signs in with a code', async () => {
    await renderAt('/i/the-token', { start: () => Promise.resolve('signed-out') });
    await userEvent.type(await screen.findByLabelText('Email'), 'alex@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await screen.findByLabelText('Code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Costco' })).toBeInTheDocument();
  });

  it('shows an invite to someone back from signing in with Google', async () => {
    const takeReturnPath = vi.fn(() => '/i/the-token');
    await renderAt('/', { takeReturnPath });

    expect(await screen.findByRole('heading', { name: 'Costco' })).toBeInTheDocument();
    expect(takeReturnPath).toHaveBeenCalledOnce();
  });

  it('shows an invite to someone back from Google who then signs in with a code', async () => {
    await renderAt('/', {
      start: () => Promise.resolve('google-failed'),
      takeReturnPath: () => '/i/the-token',
    });
    await userEvent.type(await screen.findByLabelText('Email'), 'alex@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await screen.findByLabelText('Code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Costco' })).toBeInTheDocument();
  });

  it("invites someone from a list's settings", async () => {
    await renderAt(`/lists/${GROCERIES.id}/settings`);
    await userEvent.click(await screen.findByRole('button', { name: 'Invite someone' }));

    expect(await screen.findByLabelText('Invite link')).toHaveValue(
      `${location.origin}/i/the-token`,
    );
  });

  it('uses the logo as the browser tab icon', () => {
    const icons = new DOMParser()
      .parseFromString(indexHtml, 'text/html')
      .querySelectorAll('link[rel="icon"]');

    expect([...icons].map((icon) => icon.getAttribute('href'))).toEqual(['/logo.png', '/logo.svg']);
  });

  it('uses its own icon on the iPhone home screen', () => {
    const icon = new DOMParser()
      .parseFromString(indexHtml, 'text/html')
      .querySelector('link[rel="apple-touch-icon"]');

    expect(icon?.getAttribute('href')).toBe('/icons/apple-touch-icon.png');
  });
});
