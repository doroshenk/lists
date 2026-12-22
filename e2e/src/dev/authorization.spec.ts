import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { subscribe, type Subscription } from './live';
import { whatPublisherSaid } from './publisher-logs';
import { joinTestList, TEST_LIST_ID, userId } from './test-member';
import { ask, getTestUser, type TestUser } from './test-user';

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
  setListTheme: () => `mutation { setListTheme(${list}, theme: "teal") { id } }`,
  setListMuted: () => `mutation { setListMuted(${list}, muted: true) { id } }`,
  addItem: () =>
    `mutation { addItem(${list}, id: "${randomUUID()}", name: "Eggs", at: ${now()}) { id } }`,
  editItem: () =>
    `mutation { editItem(${item}, changes: { name: "Oat milk", checked: true, starred: true }, at: ${now()}) { id } }`,
  photoUrls: () => `{ photoUrls(${list}) { itemId } }`,
  startPhotoUpload: () => `mutation { startPhotoUpload(${list}) { id } }`,
  setItemPhoto: () => `mutation { setItemPhoto(${item}, at: ${now()}) { id } }`,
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

const NOBODY = '00000000-0000-4000-8000-000000000000';

/** Every operation only admins may use. The test users are never admins. */
const adminOperations = {
  adminPeople: () => '{ adminPeople { id } }',
  adminPhotos: () => `{ adminPhotos(userId: "${userId(owner)}") { email } }`,
  adminLog: () => '{ adminLog { at } }',
  // Nobody has this id, in case a test user were ever made an admin by mistake.
  adminBlock: () => `mutation { adminBlock(userId: "${NOBODY}") }`,
  adminUnblock: () => `mutation { adminUnblock(userId: "${NOBODY}") }`,
  adminDelete: () => `mutation { adminDelete(userId: "${NOBODY}", email: "nobody@example.com") }`,
};

/** These have tests of their own. */
const LIVE = ['listChanged', 'publishListChange', 'publishRemoval'];
const listChanged = `subscription { listChanged(${list}) { listId } }`;

/** Every operation on an invite. Whoever has its link may use it, so these go by the token alone. */
const inviteOperations = {
  invite: (token: string) => `{ invite(token: "${token}") { listId alreadyMember } }`,
  acceptInvite: (token: string) => `mutation { acceptInvite(token: "${token}") { id } }`,
  declineInvite: (token: string) => `mutation { declineInvite(token: "${token}") }`,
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

/** Renames the test list. The name is new, as a change that changes nothing is not told to anyone. */
async function changeTestList(): Promise<void> {
  await ask(owner, `mutation { renameList(${list}, name: "Test ${randomUUID()}") { id } }`);
}

/** Makes an invite to the test list, and gives back its token. */
async function inviteToTestList(): Promise<string> {
  const data = await ask(owner, operations.createInvite());
  return (data.createInvite as { token: string }).token;
}

const createTestList = `mutation { createList(id: "${TEST_LIST_ID}", name: "Test", icon: "🧪") { id } }`;

let owner: TestUser;
let member: TestUser;
let stranger: TestUser;

/** Runs a test's check that people heard something. If they did not, says why, if it can. */
async function explained(check: Promise<void>, { otherwise }: Subscription): Promise<void> {
  try {
    await check;
  } catch (error) {
    console.log(`On the subscription: ${otherwise.join(', ') || 'nothing at all'}`);
    console.log(await whatPublisherSaid().catch(() => 'The publisher could not be asked'));
    throw error;
  }
}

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

  expect(names.sort()).toEqual([...Object.keys(operations), ...LIVE].sort());
});

test('every admin operation is tested here', () => {
  const schema = readFileSync(new URL('../../../api/schema.graphql', import.meta.url), 'utf8');
  const names = [...schema.matchAll(/^ {2}(admin\w*)/gm)].map(([, name]) => name);

  expect(names.sort()).toEqual(Object.keys(adminOperations).sort());
});

test('admin operations are refused to anyone who is not an admin', async () => {
  for (const [name, query] of Object.entries(adminOperations)) {
    // AppSync refuses them before the resolver, which would refuse them too.
    expect(await problemWith(owner, query()), name).toMatch(/^Not Authorized/);
    expect((await post(owner.graphqlUrl, query())).status, name).toBe(401);
  }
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
  // It acts only on whoever asks, so it is tested here and not with the list operations.
  expect((await post(owner.graphqlUrl, 'mutation { deleteAccount }')).status).toBe(401);

  expect(await testList()).toEqual(before);
});

test('only someone on a list hears when it changes, and only that it did', async () => {
  await expect(subscribe(stranger, listChanged)).rejects.toThrow('LIST_NOT_FOUND');
  await expect(subscribe({ ...stranger, accessToken: 'nobody' }, listChanged)).rejects.toThrow(
    'Unauthorized',
  );

  const subscription = await subscribe(member, listChanged);
  const { heard, close } = subscription;
  await changeTestList();
  await explained(
    expect
      .poll(() => heard, { timeout: 10_000 })
      .toContainEqual({ listChanged: { listId: TEST_LIST_ID } }),
    subscription,
  );
  close();
});

test('people hear when they join or leave a list, and nobody else does', async () => {
  const myLists = `subscription { myListsChanged(userId: "${userId(stranger)}") { userId } }`;
  await expect(subscribe(owner, myLists)).rejects.toThrow('NOT_ALLOWED');

  const subscription = await subscribe(stranger, myLists);
  const { heard, close } = subscription;
  const token = await inviteToTestList();
  await ask(stranger, inviteOperations.acceptInvite(token));
  await explained(expect.poll(() => heard.length, { timeout: 10_000 }).toBe(1), subscription);
  await ask(stranger, operations.leaveList());
  await expect.poll(() => heard.length, { timeout: 10_000 }).toBe(2);
  expect(heard[0]).toEqual({ myListsChanged: { userId: userId(stranger) } });
  close();
});

test('nobody can say that a list changed but the API itself', async () => {
  const publishing = [
    `publishListChange(${list}) { listId }`,
    `publishMyListsChange(userId: "${userId(stranger)}") { userId }`,
    `publishRemoval(${list}, userId: "${userId(owner)}") { listId }`,
  ];
  for (const user of [owner, member, stranger])
    for (const mutation of publishing)
      expect(await problemWith(user, `mutation { ${mutation} }`)).toContain('Not Authorized');
});

test('every operation on an invite is tested here', () => {
  const schema = readFileSync(new URL('../../../api/schema.graphql', import.meta.url), 'utf8');
  const names = [...schema.matchAll(/^ {2}(\w+)\([^)]*\btoken:/gm)].map(([, name]) => name);

  expect(names.sort()).toEqual(Object.keys(inviteOperations).sort());
});

test('an invite is no use to someone who is not signed in', async () => {
  const token = await inviteToTestList();

  for (const [name, query] of Object.entries(inviteOperations))
    expect((await post(owner.graphqlUrl, query(token))).status, name).toBe(401);

  expect(await problemWith(stranger, inviteOperations.invite(token))).toBeNull();
});

test('a made-up invite lets nobody in', async () => {
  const token = 'A'.repeat(43);

  expect(await problemWith(stranger, inviteOperations.invite(token))).toBe('INVITE_NOT_FOUND');
  expect(await problemWith(stranger, inviteOperations.acceptInvite(token))).toBe(
    'INVITE_NOT_FOUND',
  );
  expect(await problemWith(stranger, operations.items())).toBe('LIST_NOT_FOUND');
});

test('someone already on the list can neither use nor close an invite', async () => {
  const token = await inviteToTestList();

  for (const user of [owner, member]) {
    const { invite } = await ask(user, inviteOperations.invite(token));
    expect(invite).toEqual({ listId: TEST_LIST_ID, alreadyMember: true });
    expect(await problemWith(user, inviteOperations.acceptInvite(token))).toBe('ALREADY_MEMBER');
    expect(await problemWith(user, inviteOperations.declineInvite(token))).toBe('ALREADY_MEMBER');
  }
  expect(await problemWith(stranger, inviteOperations.invite(token))).toBeNull();
});

test('a declined or revoked invite lets nobody in', async () => {
  const declined = await inviteToTestList();
  await ask(stranger, inviteOperations.declineInvite(declined));
  const { createInvite } = await ask(
    owner,
    `mutation { createInvite(${list}) { token invite { id } } }`,
  );
  const revoked = createInvite as { token: string; invite: { id: string } };
  await ask(owner, `mutation { revokeInvite(${list}, inviteId: "${revoked.invite.id}") }`);

  for (const token of [declined, revoked.token])
    expect(await problemWith(stranger, inviteOperations.acceptInvite(token))).toBe(
      'INVITE_NOT_FOUND',
    );
  expect(await problemWith(stranger, operations.items())).toBe('LIST_NOT_FOUND');
});

test('an invite lets one person in, once', async () => {
  const token = await inviteToTestList();

  expect(await problemWith(stranger, inviteOperations.acceptInvite(token))).toBeNull();
  expect(await problemWith(stranger, operations.items())).toBeNull();
  for (const query of [inviteOperations.invite, inviteOperations.acceptInvite])
    expect(await problemWith(stranger, query(token))).toBe('INVITE_NOT_FOUND');
});

test('someone removed from a list is denied everything, and cannot let themselves back in', async () => {
  const { heard, close } = await subscribe(stranger, listChanged);
  const { createInvite } = await ask(stranger, operations.createInvite());
  const { token } = createInvite as { token: string };
  await ask(owner, `mutation { removeMember(${list}, memberId: "${userId(stranger)}") }`);

  for (const [name, query] of Object.entries(operations))
    expect(await problemWith(stranger, query()), name).toBe('LIST_NOT_FOUND');
  expect(await problemWith(stranger, inviteOperations.acceptInvite(token))).toBe(
    'INVITE_NOT_FOUND',
  );

  // Even a subscription they already had open ends.
  const toMember = await subscribe(member, listChanged);
  const onlyMemberHears = expect(async () => {
    const before = { stranger: heard.length, member: toMember.heard.length };
    await changeTestList();
    await expect.poll(() => toMember.heard.length).toBeGreaterThan(before.member);
    expect(heard.length).toBe(before.stranger);
  }).toPass({ timeout: 20_000 });
  await explained(onlyMemberHears, toMember);
  toMember.close();
  close();
});

test('a member can do everything but delete the list, remove people or give it away', async () => {
  const { deleteList, removeMember, transferOwnership, ...allowed } = operations;

  for (const query of [deleteList, removeMember, transferOwnership])
    expect(await problemWith(member, query()), query()).toBe('NOT_ALLOWED');
  const { list: kept, items } = await testList();
  // Still there, by any of the names other tests give it.
  expect(kept).toMatchObject({ name: expect.stringMatching(/^Test/) });
  expect(items).toContainEqual(expect.objectContaining({ id: itemId }));

  for (const [name, query] of Object.entries(allowed))
    expect(await problemWith(member, query()), name).toBeNull();

  // They have left, so now they are denied everything too.
  for (const [name, query] of Object.entries(operations))
    expect(await problemWith(member, query()), name).toBe('LIST_NOT_FOUND');
});
