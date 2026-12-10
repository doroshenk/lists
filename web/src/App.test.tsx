// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { AppRoutes } from './App';

afterEach(cleanup);

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );

describe('app shell', () => {
  it('shows My Lists at the root', () => {
    renderAt('/');

    expect(screen.getByRole('heading', { level: 1, name: 'My Lists' })).toBeInTheDocument();
  });

  it('shows a way home from an unknown address', () => {
    renderAt('/no-such-page');

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to My Lists' })).toHaveAttribute('href', '/');
  });

  it('puts the theme on the page', () => {
    renderAt('/');

    expect(document.querySelector('style[data-theme]')?.textContent).toContain(
      'prefers-color-scheme: dark',
    );
  });
});
