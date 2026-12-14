// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from './AuthGate';
import { AuthProblem, type AuthClient } from './client';
import { fakeAuth } from './fake-client';

afterEach(cleanup);

const open = (parts: Partial<AuthClient> = {}) => {
  const auth = fakeAuth(parts);
  const onSignedOut = vi.fn();
  render(
    <AuthGate auth={auth} onSignedOut={onSignedOut} onSigningOut={vi.fn()} onReturn={vi.fn()}>
      the app
    </AuthGate>,
  );
  return { ...auth, onSignedOut };
};
const button = (name: string) => screen.findByRole('button', { name });
const askForCode = async (email = 'alex@example.com') => {
  await userEvent.type(await screen.findByLabelText('Email'), email);
  await userEvent.click(await button('Email me a code'));
};
const enterCode = async (code = '123456') => {
  await userEvent.type(await screen.findByLabelText('Code'), code);
  await userEvent.click(await button('Sign in'));
};

describe('opening the app', () => {
  it('shows neither the app nor sign-in until it knows which', () => {
    open({ start: () => new Promise(() => undefined) });

    expect(screen.queryByText('the app')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the app for someone signed in', async () => {
    open({ start: () => Promise.resolve('signed-in') });

    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('shows sign-in to everyone else', async () => {
    open();

    expect(await screen.findByRole('heading', { name: 'Lists' })).toBeInTheDocument();
    expect(screen.queryByText('the app')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['signed-out', true],
    ['google-failed', true],
    ['signed-in', false],
  ] as const)('when %s, says nobody is signed in: %s', async (result, told) => {
    const { onSignedOut } = open({ start: () => Promise.resolve(result) });
    await screen.findByText(result === 'signed-in' ? 'the app' : 'or');

    expect(onSignedOut).toHaveBeenCalledTimes(told ? 1 : 0);
  });

  it('shows nothing while going back to Google', async () => {
    const start = vi.fn(() => Promise.resolve('redirecting' as const));
    open({ start });

    await waitFor(() => {
      expect(start).toHaveBeenCalled();
    });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says when Google sign-in failed', async () => {
    open({ start: () => Promise.resolve('google-failed') });

    expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in did not work');
  });

  it('offers another try when it cannot start', async () => {
    const start = vi
      .fn<AuthClient['start']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue('signed-in');
    open({ start });

    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection');
    await userEvent.click(await button('Try again'));

    expect(await screen.findByText('the app')).toBeInTheDocument();
  });
});

describe('Google', () => {
  it('goes to Google', async () => {
    const auth = open({ signInWithGoogle: vi.fn(() => new Promise<void>(() => undefined)) });
    await userEvent.click(await button('Continue with Google'));

    expect(auth.signInWithGoogle).toHaveBeenCalledOnce();
    expect(await button('Continue with Google')).toBeDisabled();
  });

  it('says when it cannot', async () => {
    open({ signInWithGoogle: () => Promise.reject(new AuthProblem('offline')) });
    await userEvent.click(await button('Continue with Google'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(await button('Continue with Google')).toBeEnabled();
  });
});

describe('someone already signed in, on a sign-in screen left open', () => {
  it('opens the app instead of asking for a code', async () => {
    open({ sendCode: () => Promise.reject(new AuthProblem('signed-in')) });
    await askForCode();

    expect(await screen.findByText('the app')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens the app instead of going to Google', async () => {
    open({ signInWithGoogle: () => Promise.reject(new AuthProblem('signed-in')) });
    await userEvent.click(await button('Continue with Google'));

    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('opens the app instead of taking a code', async () => {
    open({ confirmCode: () => Promise.reject(new AuthProblem('signed-in')) });
    await askForCode();
    await enterCode();

    expect(await screen.findByText('the app')).toBeInTheDocument();
  });
});

describe('asking for a code', () => {
  it.each(['', 'alex', 'alex@', 'alex@home'])('asks for a full address (%j)', async (email) => {
    const auth = open();
    const field = await screen.findByLabelText('Email');
    if (email) await userEvent.type(field, email);
    await userEvent.click(await button('Email me a code'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your email address');
    expect(field).toBeInvalid();
    expect(auth.sendCode).not.toHaveBeenCalled();
  });

  it('sends one and asks for it', async () => {
    const auth = open();
    await askForCode();

    expect(auth.sendCode).toHaveBeenCalledExactlyOnceWith('alex@example.com');
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText(/alex@example.com/)).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toHaveFocus();
    expect(screen.getByLabelText('Code')).toHaveAttribute('autocomplete', 'one-time-code');
  });

  it('sends only one however often the button is tapped', async () => {
    const auth = open({ sendCode: vi.fn(() => new Promise<never>(() => undefined)) });
    await askForCode();
    await userEvent.click(await button('Email me a code'));

    expect(auth.sendCode).toHaveBeenCalledOnce();
  });

  it.each([
    ['offline', 'No connection'],
    ['too-many', 'Too many tries'],
    ['unknown', 'Something went wrong'],
  ] as const)('explains %s', async (kind, text) => {
    open({ sendCode: () => Promise.reject(new AuthProblem(kind)) });
    await askForCode();

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByLabelText('Email')).toHaveValue('alex@example.com');
  });
});

describe('entering the code', () => {
  it('opens the app', async () => {
    const auth = open();
    await askForCode();
    await enterCode(' 123 456 ');

    expect(await screen.findByText('the app')).toBeInTheDocument();
    expect(auth.confirmCode).toHaveBeenCalledWith(
      { email: 'alex@example.com', confirms: 'sign-in' },
      '123456',
    );
  });

  it('wants a code first', async () => {
    const auth = open();
    await askForCode();
    await userEvent.click(await button('Sign in'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the code');
    expect(auth.confirmCode).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong-code', 'That code is not right'],
    ['expired', 'That code no longer works'],
    ['too-many', 'Too many tries'],
    ['offline', 'No connection'],
  ] as const)('explains %s', async (kind, text) => {
    open({ confirmCode: () => Promise.reject(new AuthProblem(kind)) });
    await askForCode();
    await enterCode();

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText('the app')).toBeNull();
  });

  it('asks for a second code when there is one', async () => {
    const second = { email: 'alex@example.com', confirms: 'sign-in' } as const;
    const confirmCode = vi
      .fn<AuthClient['confirmCode']>()
      .mockResolvedValueOnce(second)
      .mockResolvedValue('signed-in');
    open({ confirmCode });
    await askForCode();
    await enterCode();

    expect(await screen.findByText(/We sent one more code/)).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toHaveValue('');
    await enterCode('654321');
    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('sends another code', async () => {
    const auth = open();
    await askForCode();
    await userEvent.click(await button('Send a new code'));

    expect(auth.sendCode).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('We sent a new code.')).toBeInTheDocument();
  });

  it('goes back to change the address', async () => {
    open();
    await askForCode();
    await userEvent.click(await button('Use a different email'));

    expect(await screen.findByLabelText('Email')).toHaveValue('alex@example.com');
  });
});
