import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page, type Route, type WebSocketRoute } from '@playwright/test';

/** The code the pretend Cognito emails. */
export const CODE = '123456';

interface Backend {
  /** What the app reported about errors it did not expect. A test that takes them out may pass. */
  errorReports: Variables[];
}

interface Options {
  /** Whether someone is already signed in when the app opens. */
  signedIn: boolean;
  /** The name on their profile, or null for someone who has not finished first-run setup. */
  displayName: string | null;
}

/**
 * A test whose page talks to a pretend backend: the settings file, Cognito and the API. A request
 * to anywhere else off this computer fails the test, so tests never reach AWS.
 */
export const test = base.extend<Options & { backend: Backend }>({
  signedIn: [true, { option: true }],
  displayName: ['Alex Smith', { option: true }],
  backend: [
    async ({ page, signedIn, displayName }, use) => {
      const strays: string[] = [];
      await page.route(
        // A blob is something the page made itself.
        (url) => url.hostname !== 'localhost' && url.protocol !== 'blob:',
        (route) => {
          strays.push(route.request().url());
          return route.abort();
        },
      );
      await page.route('/config.json', (route) => route.fulfill({ json: CONFIG }));
      await page.route('https://cognito-idp.us-east-2.amazonaws.com/', answerCognito);
      await page.routeWebSocket(
        (url) => url.hostname !== 'localhost',
        (socket) => {
          if (socket.url().startsWith(CONFIG.graphqlUrl.replace('https:', 'wss:')))
            pretendLive(socket);
          else strays.push(socket.url());
        },
      );
      const errorReports: Variables[] = [];
      const api = {
        ...pretendApi(displayName),
        reportError: (report: Variables) => errorReports.push(report) > 0,
      };
      await page.route(CONFIG.graphqlUrl, (route) => answerApi(route, api));
      await page.route(`${PHOTO_URL}*`, answerPhotos);
      if (signedIn) await signIn(page);

      await use({ errorReports });
      expect(strays, 'requests to places the tests do not pretend to be').toEqual([]);
      expect(errorReports, 'errors the app did not expect').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Fails if the page breaks an accessibility rule that can be checked by machine. */
export async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.map(({ id, help, nodes }) => ({
    id,
    help,
    where: nodes.map((node) => node.target.join(' ')),
  }));
  expect(found).toEqual([]);
}

/** Takes the page's signal away, as going into a tunnel would. Gives back a way to find it again. */
export async function loseSignal(page: Page): Promise<() => Promise<void>> {
  // Playwright still answers the requests it pretends to when it is offline, so refuse those too.
  const refuse = (route: Route) => route.abort('internetdisconnected');
  const pretend = [CONFIG.graphqlUrl, `${PHOTO_URL}*`];
  for (const url of pretend) await page.route(url, refuse);
  await page.context().setOffline(true);
  return async () => {
    for (const url of pretend) await page.unroute(url, refuse);
    await page.context().setOffline(false);
  };
}

const USER = 'user-1';
const CONFIG = {
  userPoolId: 'us-east-2_example',
  userPoolClientId: 'example',
  authDomain: 'auth.example.com',
  graphqlUrl: 'https://api.example.com/graphql',
};

/** Where the pretend photo bucket is. */
const PHOTO_URL = 'https://photos.example.com/';
/** The picture in it, whatever was uploaded: one blue dot. */
const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#2563eb"/></svg>';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

function tokens() {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: USER, 'cognito:username': USER, iat: now, exp: now + 3600 };
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const token = `${encode({ alg: 'none' })}.${encode(claims)}.signature`;
  return { AccessToken: token, IdToken: token, RefreshToken: 'refresh' };
}

/** A session, as Amplify keeps it in local storage. */
function session(): Record<string, string> {
  const { AccessToken, IdToken, RefreshToken } = tokens();
  const prefix = `CognitoIdentityServiceProvider.${CONFIG.userPoolClientId}`;
  return {
    [`${prefix}.LastAuthUser`]: USER,
    [`${prefix}.${USER}.accessToken`]: AccessToken,
    [`${prefix}.${USER}.idToken`]: IdToken,
    [`${prefix}.${USER}.refreshToken`]: RefreshToken,
    [`${prefix}.${USER}.clockDrift`]: '0',
    'lists-signed-in-with': 'code',
  };
}

/** Puts a session where Amplify looks for one, the first time the app opens. */
async function signIn(page: Page): Promise<void> {
  await page.addInitScript((entries) => {
    if (sessionStorage.getItem('signed-in-once')) return;
    sessionStorage.setItem('signed-in-once', 'yes');
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, session());
}

/** Signs in as if in another tab, which shares local storage, leaving this page as it is. */
export async function signInElsewhere(page: Page): Promise<void> {
  await page.evaluate((entries) => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, session());
}

/** Cognito, for someone who already has an account. */
function answerCognito(route: Route): Promise<void> {
  const request = route.request();
  const action = request.headers()['x-amz-target']?.split('.')[1] ?? '';
  const answer = (json: object) => route.fulfill({ headers: CORS, json });
  const refuse = (type: string) =>
    route.fulfill({ status: 400, headers: CORS, json: { __type: type, message: type } });

  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  switch (action) {
    case 'SignUp':
      return refuse('UsernameExistsException');
    case 'InitiateAuth':
      return answer({
        ChallengeName: 'EMAIL_OTP',
        ChallengeParameters: {},
        AvailableChallenges: ['EMAIL_OTP'],
        Session: 'a-session-at-least-twenty-characters',
      });
    case 'RespondToAuthChallenge': {
      const { ChallengeResponses } = request.postDataJSON() as {
        ChallengeResponses: { EMAIL_OTP_CODE: string };
      };
      if (ChallengeResponses.EMAIL_OTP_CODE !== CODE) return refuse('CodeMismatchException');
      return answer({ AuthenticationResult: tokens(), ChallengeParameters: {} });
    }
    default:
      return answer({});
  }
}

interface PretendList {
  id: string;
  name: string;
  icon: string;
  theme: string | null;
  role: 'owner' | 'member';
  activeCount: number;
  starredCount: number;
  muted: boolean;
  members: { id: string; displayName: string | null; role: 'owner' | 'member'; joinedAt: number }[];
}

interface PretendField {
  value: unknown;
  stamp: { at: number; by: string };
}

interface PretendItem {
  id: string;
  created: { at: number; by: string };
  name: PretendField;
  quantity: PretendField | null;
  note: PretendField | null;
  starred: PretendField | null;
  checked: PretendField | null;
  photo: PretendField | null;
  addedByName: string;
  checkedByName: string | null;
}

const COSTCO_INVITE = {
  listId: '22222222-2222-4222-8222-222222222222',
  listName: 'Costco',
  icon: '📦',
  activeCount: 12,
  sentByName: 'Sam Jones',
  expiresAt: Date.UTC(2030, 11, 5, 18),
  alreadyMember: false,
};

type Variables = Record<string, unknown>;
/** Answers to each field, by its name. */
type PretendApi = Record<string, (variables: Variables) => unknown>;

/** The API, for someone with one list. */
function pretendApi(displayName: string | null): PretendApi {
  const profile = { id: USER, displayName };
  const me = () => ({ ...profile, role: 'owner' as const, joinedAt: Date.UTC(2030, 0, 1) });
  const lists: PretendList[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Groceries',
      icon: '🛒',
      theme: null,
      role: 'owner',
      activeCount: 1,
      starredCount: 0,
      muted: false,
      members: [
        me(),
        { id: 'user-2', displayName: 'Sam Jones', role: 'member', joinedAt: Date.UTC(2030, 10, 2) },
        { id: 'user-3', displayName: 'Mo', role: 'member', joinedAt: Date.UTC(2030, 10, 3) },
      ],
    },
  ];

  const pending: { id: string; sentByName: string | null; sentByMe: boolean; expiresAt: number }[] =
    [
      {
        id: 'invite-1',
        sentByName: 'Sam Jones',
        sentByMe: false,
        expiresAt: COSTCO_INVITE.expiresAt,
      },
    ];

  const findList = ({ listId }: Variables): PretendList => {
    const list = lists.find(({ id }) => id === listId);
    if (!list) throw new Error(`The pretend API has no list ${String(listId)}`);
    return list;
  };

  const newItem = (id: string, name: string, at: number): PretendItem => {
    const stamp = { at, by: USER };
    const empty = { quantity: null, note: null, starred: null, checked: null, photo: null };
    const names = { addedByName: displayName ?? '', checkedByName: null };
    return { id, created: stamp, name: { value: name, stamp }, ...empty, ...names };
  };
  const milk = newItem('item-milk', 'Milk', 1);
  milk.checked = { value: true, stamp: { at: 2, by: 'user-2' } };
  milk.checkedByName = 'Sam Jones';
  const items = new Map([
    ['item-milk', milk],
    ['item-bananas', newItem('item-bananas', 'Bananas', 3)],
  ]);

  return {
    items: (variables) => (variables.listId === lists[0]?.id ? [...items.values()] : []),
    addItem: (variables) => {
      const { id, name, at } = variables as { id: string; name: string; at: number };
      const item = newItem(id, name, at);
      items.set(id, item);
      return item;
    },
    editItem: (variables) => {
      const { itemId, changes, at } = variables as {
        itemId: string;
        changes: Record<string, unknown>;
        at: number;
      };
      const before = items.get(itemId);
      if (!before) throw new Error(`The pretend API has no item ${itemId}`);
      const fields = Object.entries(changes).map(([name, value]) => [
        name,
        { value, stamp: { at, by: USER } },
      ]);
      const item = { ...before, ...(Object.fromEntries(fields) as Partial<PretendItem>) };
      if (changes.checked !== undefined) item.checkedByName = changes.checked ? displayName : null;
      items.set(itemId, item);
      return item;
    },
    // The pretend person is an admin, so the admin page can be checked.
    adminPeople: () => [
      {
        id: USER,
        email: 'alex@example.com',
        displayName,
        signedUpAt: Date.UTC(2030, 10, 1),
        signIn: 'both',
        lastActiveAt: Date.UTC(2030, 10, 2),
        listsOwned: 1,
        listsJoined: 1,
        activeItems: 3,
        invitesSent: 1,
        photosThisHour: 0,
        codesThisHour: 1,
        errorReportsToday: 0,
        blocked: false,
        // Someone else, so the page shows what an admin can do to them.
        you: false,
        flags: ['Near the photo limit (24 of 30 this hour)'],
      },
    ],
    adminPhotos: () => ({
      email: 'sam@example.com',
      photos: [{ photoId: 'photo-1', url: `${PHOTO_URL}photo-1` }],
    }),
    adminLog: () => [
      { at: Date.UTC(2030, 10, 2), action: 'Viewed photos', email: 'sam@example.com' },
    ],
    startPhotoUpload: () => ({ id: crypto.randomUUID(), url: PHOTO_URL, fields: [] }),
    setItemPhoto: (variables) => {
      const { itemId, photoId, at } = variables as { itemId: string; photoId: unknown; at: number };
      const before = items.get(itemId);
      if (!before) throw new Error(`The pretend API has no item ${itemId}`);
      const item = { ...before, photo: { value: photoId, stamp: { at, by: USER } } };
      items.set(itemId, item);
      return item;
    },
    photoUrls: () =>
      [...items.values()].flatMap(({ photo }) => {
        const photoId = photo?.value as string | null | undefined;
        return photoId ? [{ photoId, url: `${PHOTO_URL}${photoId}` }] : [];
      }),
    deleteItem: (variables) => {
      items.delete(variables.itemId as string);
      return variables.itemId;
    },
    clearChecked: (variables) => {
      const ids = variables.itemIds as string[];
      for (const id of ids) items.delete(id);
      return ids;
    },
    me: () => profile,
    updateDisplayName: (variables) => {
      profile.displayName = variables.displayName as string;
      return profile;
    },
    deleteAccount: () => true,
    lists: () => lists,
    renameList: (variables) => {
      const list = findList(variables);
      list.name = variables.name as string;
      return list;
    },
    setListIcon: (variables) => {
      const list = findList(variables);
      list.icon = variables.icon as string;
      return list;
    },
    setListTheme: (variables) => {
      const list = findList(variables);
      list.theme = (variables.theme as string | null) ?? null;
      return list;
    },
    setListMuted: (variables) => {
      const list = findList(variables);
      list.muted = variables.muted as boolean;
      return list;
    },
    deleteList: (variables) => {
      lists.splice(lists.indexOf(findList(variables)), 1);
      return variables.listId;
    },
    invites: () => pending,
    createInvite: () => {
      const id = `invite-${String(pending.length + 1)}`;
      pending.push({
        id,
        sentByName: displayName,
        sentByMe: true,
        expiresAt: COSTCO_INVITE.expiresAt,
      });
      return { token: 'a-token', invite: { id } };
    },
    revokeInvite: (variables) => {
      pending.splice(
        pending.findIndex(({ id }) => id === variables.inviteId),
        1,
      );
      return variables.inviteId;
    },
    removeMember: (variables) => {
      const list = findList(variables);
      list.members = list.members.filter(({ id }) => id !== variables.memberId);
      return variables.memberId;
    },
    leaveList: (variables) => {
      lists.splice(lists.indexOf(findList(variables)), 1);
      return variables.listId;
    },
    transferOwnership: (variables) => {
      const list = findList(variables);
      list.role = 'member';
      for (const member of list.members)
        member.role = member.id === variables.memberId ? 'owner' : 'member';
      return list;
    },
    invite: () => ({
      ...COSTCO_INVITE,
      members: [{ ...me(), id: 'user-2', displayName: 'Sam Jones' }],
    }),
    acceptInvite: () => {
      const { listId: id, listName: name, icon, activeCount } = COSTCO_INVITE;
      const counts = { activeCount, starredCount: 0, muted: false };
      const about = { id, name, icon, theme: null, role: 'member' as const };
      const list: PretendList = { ...about, ...counts, members: [me()] };
      lists.push(list);
      return list;
    },
    declineInvite: () => true,
    pushKey: () => 'AQID',
    savePushSubscription: () => true,
    removePushSubscription: () => true,
    createList: (variables) => {
      const { id, name, icon, theme } = variables as Pick<PretendList, 'id' | 'name' | 'icon'> & {
        theme?: string | null;
      };
      const counts = { activeCount: 0, starredCount: 0, muted: false };
      const about = { id, name, icon, theme: theme ?? null, role: 'owner' as const };
      const list: PretendList = { ...about, ...counts, members: [me()] };
      lists.push(list);
      return list;
    },
  };
}

/** The bucket photos are in. */
function answerPhotos(route: Route): Promise<void> {
  if (route.request().method() === 'POST') return route.fulfill({ status: 204, headers: CORS });
  return route.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
}

/** Live updates, on which nothing ever happens. */
function pretendLive(socket: WebSocketRoute): void {
  socket.onMessage((text) => {
    const { type, id } = JSON.parse(String(text)) as { type: string; id?: string };
    if (type === 'connection_init')
      socket.send(
        JSON.stringify({ type: 'connection_ack', payload: { connectionTimeoutMs: 300_000 } }),
      );
    if (type === 'start') socket.send(JSON.stringify({ type: 'start_ack', id }));
  });
}

function answerApi(route: Route, api: PretendApi): Promise<void> {
  const request = route.request();
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const { query, variables } = request.postDataJSON() as {
    query: string;
    variables: Variables | null;
  };
  // Each of the app's requests asks for one field: the first name after the first brace.
  const field = /\{\s*(\w+)/.exec(query)?.[1] ?? '';
  const answer = api[field];
  if (!answer) throw new Error(`The pretend API has no answer for ${field}`);
  return route.fulfill({ headers: CORS, json: { data: { [field]: answer(variables ?? {}) } } });
}
