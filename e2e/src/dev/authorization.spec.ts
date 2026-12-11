import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { joinTestList, TEST_LIST_ID, userId } from './test-member';
import { getTestUser, type TestUser } from './test-user';

// Dev's API, asked directly, so nothing the app hides is taken on trust.

const itemId = randomUUID();
const list = `listId: "${TEST_LIST_ID}"`;
const item = `${list}, itemId: "${itemId}"`;
const now = () => String(Date.now());

/**
 * Every operation on a list. deleteItem goes after the others, as they need the item, and
 * leaveList after that.
 */
const operations = {
  items: () => `{ items(${list}) { id } }`,
  renameList: () => `mutation { renameList(${list}, name: "Renamed") { id } }`,
  setListIcon: () => `mutation { setListIcon(${list}, icon: "🥕") { id } }`,
  addItem: () =>
    `mutation { addItem(${list}, id: "${randomUUID()}", name: "Eggs", at: ${now()}) { id } }`,
  editItem: () =>
    `mutation { editItem(${item}, changes: { name: "Oat milk", checked: true, starred: true }, at: ${now()}) { id } }`,
  clearChecked: () => `mutation { clearChecked(${list}, itemIds: ["${itemId}"]) }`,
  invites: () => `{ invites(${list}) { id } }`,
  createInvite: () => `mutation { createInvite(${list}) { token } }`,
  revokeInvite: () => `mutation { revokeInvite(${list}, inviteId: "${'0'.repeat(64)}") }`,
  deleteItem: () => `mutation { deleteItem(${item}) }`,
  leaveList: () => `mutation { leaveList(${list}) }`,
  removeMember: () => `mutation { removeMember(${list}, memberId: "${userId(owner)}") }`,
  transferOwnership: () =>
    `mutation { transferOwnership(${list}, memberId: "${userId(owner)}") { id } }`,
  deleteList: () => `mutation { deleteList(${list}) }`,
};

interface Answer {
  data: Record<string, unknown> | null;
  errors?: { message: string }[];
}

const post = (url: string, query: string, token?: string) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: token }) },
    body: JSON.stringify({ query }),
  });

/** What went wrong, or null if nothing did. */
async function problemWith(user: TestUser, query: string): Promise<string | null> {
  const answer = (await (await post(user.graphqlUrl, query, user.accessToken)).json()) as Answer;
  return answer.errors?.[0]?.message ?? null;
}

async function ask(user: TestUser, query: string): Promise<Record<string, unknown>> {
  const answer = (await (await post(user.graphqlUrl, query, user.accessToken)).json()) as Answer;
  if (answer.errors || !answer.data) throw new Error(JSON.stringify(answer.errors));
  return answer.data;
}

/** The test list and what is on it, as its owner sees it. */
async function testList() {
  const data = await ask(
    owner,
    `{ lists { id name icon members { id role } } items(${list}) { id name { value } checked { value } } }`,
  );
  return {
    list: (data.lists as { id: string }[]).find(({ id }) => id === TEST_LIST_ID),
    items: data.items,
  };
}

const createTestList = `mutation { createList(id: "${TEST_LIST_ID}", name: "Test", icon: "🧪") { id } }`;

let owner: TestUser;
let member: TestUser;
let stranger: TestUser;

test.beforeAll(async ({ request }) => {
  owner = await getTestUser(request, 'owner');
  member = await getTestUser(request, 'member');
  stranger = await getTestUser(request, 'stranger');

  // The last run leaves its list behind.
  expect([null, 'LIST_NOT_FOUND']).toContain(await problemWith(owner, operations.deleteList()));
  await ask(owner, createTestList);
  await ask(
    owner,
    `mutation { addItem(${list}, id: "${itemId}", name: "Milk", at: ${now()}) { id } }`,
  );
  await joinTestList(member);
});

test('every operation on a list is tested here', () => {
  const schema = readFileSync(new URL('../../../api/schema.graphql', import.meta.url), 'utf8');
  const names = [...schema.matchAll(/^ {2}(\w+)\([^)]*\blistId:/gm)].map(([, name]) => name);

  expect(names.sort()).toEqual(Object.keys(operations).sort());
});

test('someone who is not on a list is denied everything, and told nothing', async () => {
  const before = await testList();

  for (const [name, query] of Object.entries(operations))
    expect(await problemWith(stranger, query()), name).toBe('LIST_NOT_FOUND');

  expect(await problemWith(stranger, createTestList)).toBe('LIST_ID_INVALID');
  const { lists } = await ask(stranger, '{ lists { id } }');
  expect(lists).not.toContainEqual({ id: TEST_LIST_ID });
  expect(await testList()).toEqual(before);
});

test('someone who is not signed in is denied everything', async () => {
  const before = await testList();

  for (const [name, query] of Object.entries(operations))
    expect((await post(owner.graphqlUrl, query())).status, name).toBe(401);

  expect(await testList()).toEqual(before);
});

test('a member can do everything but delete the list, remove people or give it away', async () => {
  const { deleteList, removeMember, transferOwnership, ...allowed } = operations;

  for (const query of [deleteList, removeMember, transferOwnership])
    expect(await problemWith(member, query()), query()).toBe('NOT_ALLOWED');
  const { list: kept, items } = await testList();
  expect(kept).toMatchObject({ name: 'Test' });
  expect(items).toContainEqual(expect.objectContaining({ id: itemId }));

  for (const [name, query] of Object.entries(allowed))
    expect(await problemWith(member, query()), name).toBeNull();

  // They have left, so now they are denied everything too.
  for (const [name, query] of Object.entries(operations))
    expect(await problemWith(member, query()), name).toBe('LIST_NOT_FOUND');
});
