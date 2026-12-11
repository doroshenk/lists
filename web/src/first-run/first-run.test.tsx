// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeProfile } from './fake-profile';
import { FirstRunGate } from './FirstRunGate';
import { isInstalled, phoneType } from './phone';
import { forgetProfile, type ProfileClient } from './profile';
import { useProfile } from './profile-context';

vi.mock('./phone', () => ({ isInstalled: vi.fn(), phoneType: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(isInstalled).mockReturnValue(false);
  vi.mocked(phoneType).mockReturnValue('iphone');
});
afterEach(cleanup);

const open = (parts: Partial<ProfileClient> = {}) => {
  const profile = fakeProfile(parts);
  render(<FirstRunGate profile={profile}>the app</FirstRunGate>);
  return profile;
};
const newcomer = { load: () => Promise.resolve({ id: 'u1', displayName: null }) };
const offline = () => Promise.reject(new ApiProblem('OFFLINE'));
const click = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name }));
};
const enterName = async (name: string) => {
  const field = await screen.findByLabelText('Display name');
  await userEvent.clear(field);
  if (name) await userEvent.type(field, name);
  await click('Continue');
};

describe('someone with a name', () => {
  it('goes straight to the app', async () => {
    open();

    expect(screen.queryByText('the app')).toBeNull();
    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('opens the app with no signal after the first time', async () => {
    open();
    await screen.findByText('the app');
    cleanup();

    open({ load: offline });
    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('opens the app when there is no signal to check who they are', async () => {
    open();
    await screen.findByText('the app');
    cleanup();

    open({ load: offline, userId: () => Promise.resolve(undefined) });
    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('is not taken for whoever used this phone before', async () => {
    open();
    await screen.findByText('the app');
    cleanup();

    open({ userId: () => Promise.resolve('u2'), load: offline });
    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection');
    expect(screen.queryByText('the app')).toBeNull();
    cleanup();

    open({
      userId: () => Promise.resolve('u2'),
      load: () => Promise.resolve({ id: 'u2', displayName: null }),
    });
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument();
  });

  it('ignores a damaged memory of them', async () => {
    localStorage.setItem('lists-profile', '{oops');
    open();

    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('is asked again if their name turns out to be missing', async () => {
    open();
    await screen.findByText('the app');
    cleanup();

    open(newcomer);
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument();
  });

  it('is not remembered once forgotten', async () => {
    open();
    await screen.findByText('the app');
    cleanup();

    forgetProfile();
    open({ load: () => new Promise(() => undefined) });
    expect(screen.queryByText('the app')).toBeNull();
  });
});

describe('the profile inside the app', () => {
  function Name() {
    const { displayName, save } = useProfile();
    return (
      <button type="button" onClick={() => void save('Sam')}>
        {displayName}
      </button>
    );
  }
  const openName = (parts: Partial<ProfileClient> = {}) => {
    render(
      <FirstRunGate profile={fakeProfile(parts)}>
        <Name />
      </FirstRunGate>,
    );
  };

  it('has the name, and changes it', async () => {
    openName();
    await click('Alex');

    expect(await screen.findByRole('button', { name: 'Sam' })).toBeInTheDocument();
    cleanup();

    openName({ load: offline });
    expect(await screen.findByRole('button', { name: 'Sam' })).toBeInTheDocument();
  });

  it('has the name someone new just gave', async () => {
    vi.mocked(isInstalled).mockReturnValue(true);
    openName(newcomer);
    await enterName('Kim');

    expect(await screen.findByRole('button', { name: 'Kim' })).toBeInTheDocument();
  });

  it('picks up a name changed on another phone', async () => {
    openName();
    await screen.findByRole('button', { name: 'Alex' });
    cleanup();

    openName({ load: () => Promise.resolve({ id: 'u1', displayName: 'Alexandra' }) });
    expect(await screen.findByRole('button', { name: 'Alexandra' })).toBeInTheDocument();
  });
});

describe('when the profile cannot be loaded', () => {
  it('offers another try', async () => {
    const load = vi
      .fn<ProfileClient['load']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockResolvedValue({ id: 'u1', displayName: 'Alex' });
    open({ load });

    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection');
    await click('Try again');
    expect(await screen.findByText('the app')).toBeInTheDocument();
  });
});

describe('step 1, the name', () => {
  it('asks what to call them', async () => {
    open(newcomer);

    expect(
      await screen.findByRole('heading', { name: 'What should we call you?' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument();
  });

  it('starts with the name Google gave', async () => {
    open({ ...newcomer, suggestedName: () => Promise.resolve('Alex Smith') });

    expect(await screen.findByLabelText('Display name')).toHaveValue('Alex Smith');
    expect(screen.getByText('AS')).toBeInTheDocument();
  });

  it('shows their initials as they type', async () => {
    open(newcomer);
    await userEvent.type(await screen.findByLabelText('Display name'), 'mary jane');

    expect(screen.getByText('MJ')).toBeInTheDocument();
  });

  it.each([
    ['', 'Enter a name'],
    ['   ', 'Enter a name'],
    ['a'.repeat(31), '30 characters or fewer'],
  ])('refuses %j', async (name, message) => {
    const profile = open(newcomer);
    await enterName(name);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Display name')).toBeInvalid();
    expect(profile.save).not.toHaveBeenCalled();
  });

  it.each([
    ['OFFLINE', 'No connection'],
    ['SOMETHING_WENT_WRONG', 'Something went wrong'],
  ])('explains a save that failed (%s)', async (code, message) => {
    open({ ...newcomer, save: () => Promise.reject(new ApiProblem(code)) });
    await enterName('Alex');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Display name')).toHaveValue('Alex');
  });

  it('saves the name and moves on', async () => {
    const profile = open(newcomer);
    await enterName('  Alex ');

    expect(
      await screen.findByRole('heading', { name: 'Add Lists to your Home Screen' }),
    ).toBeInTheDocument();
    expect(profile.save).toHaveBeenCalledExactlyOnceWith('Alex');
  });
});

describe('step 2, the home screen', () => {
  const reachStep2 = async () => {
    open(newcomer);
    await enterName('Alex');
    await screen.findByText('Step 2 of 2');
  };

  it('shows iPhone steps on an iPhone', async () => {
    await reachStep2();

    expect(screen.getByRole('button', { name: 'iPhone' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/tap the Share button/)).toBeInTheDocument();
  });

  it('shows Android steps on Android', async () => {
    vi.mocked(phoneType).mockReturnValue('android');
    await reachStep2();

    expect(screen.getByRole('button', { name: 'Android' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/In Chrome/)).toBeInTheDocument();
  });

  it('can show the other phone’s steps', async () => {
    await reachStep2();
    await click('Android');

    expect(screen.getByText(/In Chrome/)).toBeInTheDocument();
    expect(screen.queryByText(/In Safari/)).toBeNull();
  });

  it.each(["I've added it", 'Skip for now'])('goes on to the app after %s', async (name) => {
    await reachStep2();
    await click(name);

    expect(await screen.findByText('the app')).toBeInTheDocument();
  });

  it('is left out when the app is already on the home screen', async () => {
    vi.mocked(isInstalled).mockReturnValue(true);
    open(newcomer);
    await screen.findByLabelText('Display name');
    expect(screen.queryByText(/Step 1/)).toBeNull();
    await enterName('Alex');

    await waitFor(() => {
      expect(screen.getByText('the app')).toBeInTheDocument();
    });
  });

  it('does not come back the next time', async () => {
    await reachStep2();
    await click('Skip for now');
    cleanup();

    open();
    expect(await screen.findByText('the app')).toBeInTheDocument();
  });
});
