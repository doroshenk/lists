// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isInstalled, isPhone } from '../first-run/phone';
import { InstallBanner } from './InstallBanner';
import { InstallScreen } from './InstallScreen';

vi.mock('../first-run/phone', () => ({
  isInstalled: vi.fn(),
  isPhone: vi.fn(),
  phoneType: () => 'iphone',
}));

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(isInstalled).mockReturnValue(false);
  vi.mocked(isPhone).mockReturnValue(true);
});
afterEach(cleanup);

const open = (path = '/') => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<InstallBanner otherwise={<p>Something else</p>} />} />
        <Route path="/install" element={<InstallScreen />} />
      </Routes>
    </MemoryRouter>,
  );
};
const banner = () => screen.queryByRole('link', { name: 'Show me how' });

describe('the banner', () => {
  it('leads to how to put the app on the home screen, and back', async () => {
    open();
    await userEvent.click(screen.getByRole('link', { name: 'Show me how' }));
    expect(
      screen.getByRole('heading', { name: 'Add Lists to your Home Screen' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Step 2/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(banner()).toBeInTheDocument();
  });

  it('is not shown once the app is installed', () => {
    vi.mocked(isInstalled).mockReturnValue(true);
    open();

    expect(banner()).toBeNull();
    expect(screen.getByText('Something else')).toBeInTheDocument();
  });

  it('is not shown on a computer', () => {
    vi.mocked(isPhone).mockReturnValue(false);
    open();

    expect(banner()).toBeNull();
  });

  it('can be put away until the app is next opened', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(banner()).toBeNull();
    cleanup();
    open();
    expect(banner()).toBeNull();
    cleanup();
    sessionStorage.clear();
    open();

    expect(banner()).toBeInTheDocument();
  });
});
