// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
import { AppRoutes } from './App';
import { fakeAuth } from './auth/fake-client';
import { fakeProfile } from './first-run/fake-profile';

afterEach(cleanup);

const renderAt = async (path: string) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes
        auth={fakeAuth({ start: () => Promise.resolve('signed-in') })}
        profile={fakeProfile()}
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

  it('shows a way home from an unknown address', async () => {
    await renderAt('/no-such-page');

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to My Lists' })).toHaveAttribute('href', '/');
  });

  it('puts the theme on the page', async () => {
    await renderAt('/');

    expect(document.querySelector('style[data-theme]')?.textContent).toContain(
      'prefers-color-scheme: dark',
    );
  });

  it.each(['/', '/no-such-page'])('shows the logo at %s', async (path) => {
    await renderAt(path);

    expect(screen.getByRole('img', { name: 'Lists' })).toHaveAttribute('src', '/logo.svg');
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
