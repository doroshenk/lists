import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page, type Route } from '@playwright/test';

/** The code the pretend Cognito emails. */
export const CODE = '123456';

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
export const test = base.extend<Options & { backend: undefined }>({
  signedIn: [true, { option: true }],
  displayName: ['Alex Smith', { option: true }],
  backend: [
    async ({ page, signedIn, displayName }, use) => {
      const strays: string[] = [];
      await page.route(
        (url) => url.hostname !== 'localhost',
        (route) => {
          strays.push(route.request().url());
          return route.abort();
        },
      );
      await page.route('/config.json', (route) => route.fulfill({ json: CONFIG }));
      await page.route('https://cognito-idp.us-east-2.amazonaws.com/', answerCognito);
      const profile = { id: USER, displayName };
      await page.route(CONFIG.graphqlUrl, (route) => answerApi(route, profile));
      if (signedIn) await signIn(page);

      await use(undefined);
      expect(strays, 'requests to places the tests do not pretend to be').toEqual([]);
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

const USER = 'user-1';
const CONFIG = {
  userPoolId: 'us-east-2_example',
  userPoolClientId: 'example',
  authDomain: 'auth.example.com',
  graphqlUrl: 'https://api.example.com/graphql',
};

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

function tokens() {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: USER, 'cognito:username': USER, iat: now, exp: now + 3600 };
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const token = `${encode({ alg: 'none' })}.${encode(claims)}.signature`;
  return { AccessToken: token, IdToken: token, RefreshToken: 'refresh' };
}

/** Puts a session where Amplify looks for one, the first time the app opens. */
async function signIn(page: Page): Promise<void> {
  const { AccessToken, IdToken, RefreshToken } = tokens();
  const prefix = `CognitoIdentityServiceProvider.${CONFIG.userPoolClientId}`;
  await page.addInitScript(
    (entries) => {
      if (sessionStorage.getItem('signed-in-once')) return;
      sessionStorage.setItem('signed-in-once', 'yes');
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    },
    {
      [`${prefix}.LastAuthUser`]: USER,
      [`${prefix}.${USER}.accessToken`]: AccessToken,
      [`${prefix}.${USER}.idToken`]: IdToken,
      [`${prefix}.${USER}.refreshToken`]: RefreshToken,
      [`${prefix}.${USER}.clockDrift`]: '0',
      'lists-signed-in-with': 'code',
    },
  );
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
    case 'ResendConfirmationCode':
      return refuse('InvalidParameterException');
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

function answerApi(
  route: Route,
  profile: { id: string; displayName: string | null },
): Promise<void> {
  const request = route.request();
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const { query, variables } = request.postDataJSON() as {
    query: string;
    variables: { displayName: string } | null;
  };
  if (!query.includes('updateDisplayName'))
    return route.fulfill({ headers: CORS, json: { data: { me: profile } } });
  profile.displayName = variables?.displayName ?? null;
  return route.fulfill({ headers: CORS, json: { data: { updateDisplayName: profile } } });
}
