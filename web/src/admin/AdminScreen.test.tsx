// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminRefused, type AdminClient } from './admin';
import { AdminScreen } from './AdminScreen';
import { fakeAdmin } from './fake-admin';

afterEach(cleanup);

const show = (admin: AdminClient) =>
  render(
    <MemoryRouter>
      <AdminScreen admin={admin} />
    </MemoryRouter>,
  );

describe('AdminScreen', () => {
  it('shows an admin how many people there are', async () => {
    show(fakeAdmin({ people: () => Promise.resolve([{ id: 'u1' }, { id: 'u2' }]) }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
    expect(await screen.findByText('2 people')).toBeInTheDocument();
  });

  it('says one person, not one people', async () => {
    show(fakeAdmin({ people: () => Promise.resolve([{ id: 'u1' }]) }));

    expect(await screen.findByText('1 person')).toBeInTheDocument();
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
