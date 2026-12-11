import { randomUUID } from 'node:crypto';
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export interface TestUser {
  email: string;
  /** The app's Cognito client. */
  clientId: string;
  graphqlUrl: string;
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

/**
 * Gets a session on dev for a test user, making the user if there is none. People never have
 * passwords, but a test cannot read an emailed code, so each run gives its user a new random one.
 */
export async function getTestUser(request: APIRequestContext, name: string): Promise<TestUser> {
  const response = await request.get('/config.json');
  const { userPoolId, userPoolClientId, graphqlUrl } = (await response.json()) as {
    userPoolId: string;
    userPoolClientId: string;
    graphqlUrl: string;
  };
  const cognito = new CognitoIdentityProviderClient({ region: 'us-east-2' });
  const email = `e2e-${name}@example.com`;
  const user = { UserPoolId: userPoolId, Username: email };
  const password = `${randomUUID()}aA1!`;

  try {
    await cognito.send(
      new AdminCreateUserCommand({
        ...user,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
        ],
      }),
    );
  } catch (error) {
    if ((error as Error).name !== 'UsernameExistsException') throw error;
  }
  await cognito.send(
    new AdminSetUserPasswordCommand({ ...user, Password: password, Permanent: true }),
  );
  const { AuthenticationResult: tokens } = await cognito.send(
    new InitiateAuthCommand({
      ClientId: userPoolClientId,
      AuthFlow: 'USER_AUTH',
      AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: 'PASSWORD', PASSWORD: password },
    }),
  );
  const { AccessToken, IdToken, RefreshToken } = tokens ?? {};
  if (!AccessToken || !IdToken || !RefreshToken) throw new Error('Cognito gave no session');

  return {
    email,
    clientId: userPoolClientId,
    graphqlUrl,
    accessToken: AccessToken,
    idToken: IdToken,
    refreshToken: RefreshToken,
  };
}

/** Opens the app on dev as a test user, at My Lists. */
export async function openAsTestUser(page: Page, name: string): Promise<TestUser> {
  const user = await getTestUser(page.request, name);

  // Where Amplify looks for a session. Only the first page gets it, so signing out lasts.
  const prefix = `CognitoIdentityServiceProvider.${user.clientId}`;
  await page.goto('/');
  await page.evaluate(
    (entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    },
    {
      [`${prefix}.LastAuthUser`]: user.email,
      [`${prefix}.${user.email}.accessToken`]: user.accessToken,
      [`${prefix}.${user.email}.idToken`]: user.idToken,
      [`${prefix}.${user.email}.refreshToken`]: user.refreshToken,
      [`${prefix}.${user.email}.clockDrift`]: '0',
    },
  );
  await page.reload();

  // A brand new test user has first-run setup to get through.
  const settings = page.getByRole('link', { name: 'Settings' });
  const newcomer = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(settings.or(newcomer)).toBeVisible({ timeout: 15_000 });
  if (await newcomer.isVisible()) {
    await page.getByLabel('Display name').fill('Nightly');
    await newcomer.click();
    await page.getByRole('button', { name: 'Skip for now' }).click();
  }
  return user;
}

/** Asks dev's API something directly, as a test user. */
export async function ask(user: TestUser, query: string): Promise<Record<string, unknown>> {
  const response = await fetch(user.graphqlUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: user.accessToken },
    body: JSON.stringify({ query }),
  });
  const { data, errors } = (await response.json()) as {
    data: Record<string, unknown> | null;
    errors?: { message: string }[];
  };
  if (errors || !data) throw new Error(JSON.stringify(errors));
  return data;
}
