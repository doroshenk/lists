// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { ListsClient } from '../lists/lists';
import { COSTCO, fakeInvites } from './fake-invites';
import { INVITE_PATH, type InvitesClient, type ReceivedInvite } from './invites';
import { InviteScreen } from './InviteScreen';

afterEach(cleanup);

const open = async (parts: Partial<InvitesClient> = {}, listParts: Partial<ListsClient> = {}) => {
  const invites = fakeInvites(parts);
  render(
    <MemoryRouter initialEntries={['/i/the-token']}>
      <Routes>
        <Route path="/" element={<p>My Lists</p>} />
        <Route path={`/lists/${COSTCO.listId}`} element={<p>The list</p>} />
        <Route
          path={INVITE_PATH}
          element={<InviteScreen invites={invites} lists={fakeLists(listParts)} />}
        />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('main');
  await vi.waitFor(() => {
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  });
  return invites;
};
const openWith = (parts: Partial<ReceivedInvite>) =>
  open({ read: () => Promise.resolve({ ...COSTCO, ...parts }) });
const fails = (code: string) => () => Promise.reject(new ApiProblem(code));
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('an invite', () => {
  it('says who it is from and what it is to', async () => {
    const { read } = await open();

    expect(read).toHaveBeenCalledWith('the-token');
    expect(screen.getByText('John invited you to')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Costco' })).toBeInTheDocument();
    expect(screen.getByText('12 items · 2 members')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Shared by John, Alex' })).toBeInTheDocument();
    expect(screen.getByText('This invite works once and expires Dec 5.')).toBeInTheDocument();
  });

  it('counts one of each', async () => {
    await openWith({ activeCount: 1, members: GROCERIES.members.slice(0, 1) });

    expect(screen.getByText('1 item · 1 member')).toBeInTheDocument();
  });

  it('names nobody when whoever sent it has gone', async () => {
    await openWith({ sentByName: null });

    expect(screen.getByText('You are invited to')).toBeInTheDocument();
  });

  it('says so when it no longer works', async () => {
    await open({ read: fails('INVITE_NOT_FOUND') });

    expect(screen.getByText(/This invite no longer works/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Go to My Lists' }));
    expect(screen.getByText('My Lists')).toBeInTheDocument();
  });

  it('can be tried again when it does not load', async () => {
    const read = vi
      .fn<InvitesClient['read']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockResolvedValue(COSTCO);
    await open({ read });
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    await press('Try again');

    expect(await screen.findByRole('heading', { name: 'Costco' })).toBeInTheDocument();
  });

  it('leads to the list for someone already on it', async () => {
    await openWith({ alreadyMember: true });
    expect(screen.getByText('You are already on this list.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Open list' }));

    expect(screen.getByText('The list')).toBeInTheDocument();
  });
});

describe('joining', () => {
  it('opens the list', async () => {
    const { accept } = await open();
    await press('Join list');

    expect(accept).toHaveBeenCalledExactlyOnceWith('the-token');
    expect(await screen.findByText('The list')).toBeInTheDocument();
  });

  it('opens the list for someone already on it', async () => {
    await open({ accept: fails('ALREADY_MEMBER') });
    await press('Join list');

    expect(await screen.findByText('The list')).toBeInTheDocument();
  });

  it.each([
    ['OFFLINE', 'No connection'],
    ['UNKNOWN', 'Something went wrong'],
    ['TOO_MANY_MEMBERS', 'This list is full'],
    ['TOO_MANY_LISTS', 'You are on 50 lists'],
  ])('explains when it fails (%s)', async (code, message) => {
    await open({ accept: fails(code) });
    await press('Join list');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Join list' })).toBeEnabled();
  });

  it('says so when someone else used it first', async () => {
    await open({ accept: fails('INVITE_NOT_FOUND') });
    await press('Join list');

    expect(await screen.findByText(/This invite no longer works/)).toBeInTheDocument();
  });

  it('opens the list if they joined the first time, but the answer was lost', async () => {
    const accept = vi
      .fn<InvitesClient['accept']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockRejectedValueOnce(new ApiProblem('INVITE_NOT_FOUND'));
    const joined = { ...GROCERIES, id: COSTCO.listId };
    await open({ accept }, { load: () => Promise.resolve([joined]) });
    await press('Join list');
    await press('Join list');

    expect(await screen.findByText('The list')).toBeInTheDocument();
  });

  it('copes when it cannot tell whether they joined', async () => {
    await open({ accept: fails('INVITE_NOT_FOUND') }, { load: fails('OFFLINE') });
    await press('Join list');

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  });
});

describe('declining', () => {
  it('goes to My Lists', async () => {
    const { decline } = await open();
    await press('Decline');

    expect(decline).toHaveBeenCalledExactlyOnceWith('the-token');
    expect(await screen.findByText('My Lists')).toBeInTheDocument();
  });

  it('explains when it fails', async () => {
    await open({ decline: fails('OFFLINE') });
    await press('Decline');

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  });

  it('leaves the list alone for someone already on it', async () => {
    await open({ decline: fails('ALREADY_MEMBER') });
    await press('Decline');

    expect(await screen.findByText('You are already on this list.')).toBeInTheDocument();
  });
});
