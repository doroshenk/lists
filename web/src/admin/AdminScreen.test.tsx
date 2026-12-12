// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminRefused, type AdminClient, type AdminPerson } from './admin';
import { AdminScreen } from './AdminScreen';
import { fakeAdmin } from './fake-admin';

afterEach(cleanup);

const person = (id: string, more: Partial<AdminPerson> = {}): AdminPerson => ({
  id,
  email: `${id}@example.com`,
  displayName: null,
  signedUpAt: Date.UTC(2030, 0, 1, 12),
  signIn: 'code',
  lastActiveAt: null,
  listsOwned: 0,
  listsJoined: 0,
  activeItems: 0,
  invitesSent: 0,
  photosThisHour: 0,
  codesThisHour: 0,
  errorReportsToday: 0,
  flags: [],
  ...more,
});

const show = (admin: AdminClient) =>
  render(
    <MemoryRouter>
      <AdminScreen admin={admin} />
    </MemoryRouter>,
  );

describe('AdminScreen', () => {
  it('shows an admin how many people there are', async () => {
    show(fakeAdmin({ people: () => Promise.resolve([person('u1'), person('u2')]) }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
    expect(await screen.findByText('2 people')).toBeInTheDocument();
  });

  it('says one person, not one people', async () => {
    show(fakeAdmin({ people: () => Promise.resolve([person('u1')]) }));

    expect(await screen.findByText('1 person')).toBeInTheDocument();
  });

  it("shows each person's details and how much they use Lists", async () => {
    show(
      fakeAdmin({
        people: () =>
          Promise.resolve([
            person('sam', {
              displayName: 'Sam',
              signIn: 'both',
              lastActiveAt: Date.UTC(2030, 0, 9, 12),
              listsOwned: 2,
              listsJoined: 1,
              activeItems: 14,
              invitesSent: 1,
              photosThisHour: 3,
              codesThisHour: 1,
              errorReportsToday: 2,
            }),
            person('alex', { signIn: 'google' }),
          ]),
      }),
    );

    const sam = within(await screen.findByRole('listitem', { name: 'Sam' }));
    expect(sam.getByText('sam@example.com')).toBeInTheDocument();
    expect(sam.getByText('Signed up Jan 1, 2030 · Google and email code')).toBeInTheDocument();
    expect(sam.getByText('Last active Jan 9, 2030')).toBeInTheDocument();
    expect(sam.getByText('2 lists owned · 1 joined · 14 items · 1 invite')).toBeInTheDocument();
    expect(
      sam.getByText('This hour: 3 photos, 1 code · Today: 2 error reports'),
    ).toBeInTheDocument();

    const alex = within(screen.getByRole('listitem', { name: 'No name yet' }));
    expect(alex.getByText('Signed up Jan 1, 2030 · Google')).toBeInTheDocument();
    expect(alex.getByText('Never active')).toBeInTheDocument();
    expect(alex.getByText('0 lists owned · 0 joined · 0 items · 0 invites')).toBeInTheDocument();
  });

  it('shows why anyone is flagged', async () => {
    show(
      fakeAdmin({
        people: () =>
          Promise.resolve([
            person('sam', {
              displayName: 'Sam',
              flags: ['Near the list limit (40 of 50)', '3 error reports today'],
            }),
            person('alex', { displayName: 'Alex' }),
          ]),
      }),
    );

    const sam = within(await screen.findByRole('listitem', { name: 'Sam' }));
    const flags = within(sam.getByRole('list', { name: 'Flags' }));
    expect(flags.getAllByRole('listitem').map((flag) => flag.textContent)).toEqual([
      'Near the list limit (40 of 50)',
      '3 error reports today',
    ]);
    expect(
      within(screen.getByRole('listitem', { name: 'Alex' })).queryByRole('list', { name: 'Flags' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('2 people · 1 flagged')).toBeInTheDocument();
  });

  it('says when someone signs in with an email code', async () => {
    show(fakeAdmin({ people: () => Promise.resolve([person('u1')]) }));

    expect(await screen.findByText('Signed up Jan 1, 2030 · Email code')).toBeInTheDocument();
  });

  it('looks like any unknown page to anyone else', async () => {
    show(fakeAdmin({ people: () => Promise.reject(new AdminRefused()) }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Admin')).not.toBeInTheDocument();
  });

  it('says when it could not load, and tries again', async () => {
    const people = vi
      .fn<AdminClient['people']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([]);
    show(fakeAdmin({ people }));

    expect(await screen.findByText('Could not load. Check your connection.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('0 people')).toBeInTheDocument();
  });
});
