// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminClient } from './admin';
import { AdminPhotosScreen } from './AdminPhotosScreen';
import { answeringAdmin, fakeAdmin } from './fake-admin';

afterEach(cleanup);

const show = (admin: AdminClient) =>
  render(
    <MemoryRouter initialEntries={['/admin/people/sam/photos']}>
      <Routes>
        <Route path="/admin/people/:userId/photos" element={<AdminPhotosScreen admin={admin} />} />
      </Routes>
    </MemoryRouter>,
  );

describe('AdminPhotosScreen', () => {
  it('shows the photos a person put on items, and whose they are', async () => {
    const photos = vi.fn<AdminClient['photos']>(() =>
      Promise.resolve({
        email: 'sam@example.com',
        photos: [
          { photoId: 'p1', url: 'https://bucket.test/p1' },
          { photoId: 'p2', url: 'https://bucket.test/p2' },
        ],
      }),
    );
    show(answeringAdmin({ photos }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Photos' })).toBeInTheDocument();
    expect(screen.getByText('sam@example.com')).toBeInTheDocument();
    expect(
      screen.getAllByRole('img', { name: /^Photo/ }).map((img) => img.getAttribute('src')),
    ).toEqual(['https://bucket.test/p1', 'https://bucket.test/p2']);
    expect(screen.getByRole('link', { name: 'Back to Admin' })).toHaveAttribute('href', '/admin');
    expect(photos).toHaveBeenCalledExactlyOnceWith('sam');
  });

  it('says when they have none', async () => {
    show(
      answeringAdmin({
        photos: () => Promise.resolve({ email: 'sam@example.com', photos: [] }),
      }),
    );

    expect(await screen.findByText('No photos.')).toBeInTheDocument();
  });

  it('looks like any unknown page to anyone else', async () => {
    show(fakeAdmin());

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('says when it could not load', async () => {
    show(answeringAdmin({ photos: () => Promise.reject(new Error('offline')) }));

    expect(await screen.findByText('Could not load. Check your connection.')).toBeInTheDocument();
  });
});
