// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { isListIcon } from '@lists/shared';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeLists, GROCERIES } from './fake-lists';
import { LIST_ICONS } from './icons';
import type { ListsClient, NewList } from './lists';
import { NewListScreen } from './NewListScreen';

afterEach(cleanup);

const open = (create: ListsClient['create'] = () => Promise.resolve(GROCERIES)) => {
  const spy = vi.fn(create);
  render(
    <MemoryRouter initialEntries={['/new']}>
      <Routes>
        <Route path="/" element={<p>My Lists</p>} />
        <Route path={`/lists/${GROCERIES.id}`} element={<p>Groceries</p>} />
        <Route path="/new" element={<NewListScreen lists={fakeLists({ create: spy })} />} />
      </Routes>
    </MemoryRouter>,
  );
  return spy;
};
const typeName = (name: string) => userEvent.type(screen.getByLabelText('Name'), name);
const press = () => userEvent.click(screen.getByRole('button', { name: 'Create list' }));
const sent = (spy: ReturnType<typeof open>, call: number): NewList | undefined =>
  spy.mock.calls[call]?.[0];

describe('list icons', () => {
  it('are all ones the API takes, with no two the same', () => {
    for (const { icon } of LIST_ICONS) expect(isListIcon(icon), icon).toBe(true);
    expect(new Set(LIST_ICONS.map(({ icon }) => icon)).size).toBe(LIST_ICONS.length);
    expect(new Set(LIST_ICONS.map(({ label }) => label)).size).toBe(LIST_ICONS.length);
  });
});

describe('a new list', () => {
  it('is made with its name and icon, then opens', async () => {
    const create = open();
    await typeName(' Costco ');
    await userEvent.click(screen.getByRole('radio', { name: 'Box' }));
    await press();

    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(create).toHaveBeenCalledOnce();
    expect(sent(create, 0)).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      name: 'Costco',
      icon: '📦',
      theme: null,
    });
  });

  it('starts with no theme, and can have one', async () => {
    const create = open();
    expect(screen.getByRole('radio', { name: 'No theme' })).toBeChecked();
    expect(screen.getAllByRole('radio', { name: /^(No theme|Red|Teal|Brown)$/ })).toHaveLength(4);
    await typeName('Costco');
    await userEvent.click(screen.getByRole('radio', { name: 'Teal' }));
    await press();

    await screen.findByText('Groceries');
    expect(sent(create, 0)).toMatchObject({ name: 'Costco', theme: 'teal' });
  });

  it('starts with a shopping cart', () => {
    open();

    expect(screen.getByRole('radio', { name: 'Shopping cart' })).toBeChecked();
  });

  it.each([
    [' ', 'Enter a name'],
    ['a'.repeat(51), '50 characters or fewer'],
  ])('cannot be called %j', async (name, message) => {
    const create = open();
    await typeName(name);
    await press();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiProblem('OFFLINE'), 'No connection'],
    [new ApiProblem('TOO_MANY_LISTS'), '50 lists'],
    [new Error('x'), 'Something went wrong'],
  ])('explains %s', async (error, message) => {
    open(() => Promise.reject(error));
    await typeName('Costco');
    await press();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Create list' })).toBeEnabled();
  });

  it('is sent again as the same list, in case it did arrive', async () => {
    const create = open(() => Promise.reject(new ApiProblem('OFFLINE')));
    await typeName('Costco');
    await press();
    await press();

    expect(sent(create, 1)).toEqual(sent(create, 0));
  });

  it('is another list once it is changed, as the API would keep the first one as it was', async () => {
    const create = open(() => Promise.reject(new ApiProblem('OFFLINE')));
    await typeName('Costco');
    await press();
    await typeName('!');
    await press();

    expect(sent(create, 1)?.name).toBe('Costco!');
    expect(sent(create, 1)?.id).not.toBe(sent(create, 0)?.id);
  });

  it('is made only once', async () => {
    const create = open(() => new Promise(() => undefined));
    await typeName('Costco');
    await press();
    await press();

    expect(create).toHaveBeenCalledOnce();
  });

  it('can be left', async () => {
    open();
    await userEvent.click(screen.getByRole('link', { name: 'Back to My Lists' }));

    expect(screen.getByText('My Lists')).toBeInTheDocument();
  });
});
