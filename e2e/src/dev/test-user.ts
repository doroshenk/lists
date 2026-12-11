import { randomUUID } from 'node:crypto';
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import type { Page } from '@playwright/test';

/**
 * Signs a test user in to dev, making the user if there is none. People never have passwords, but
 * a test cannot read an emailed code, so each run gives its user a new random one.
 */
export async function signInTestUser(page: Page, name: string): Promise<void> {
  const response = await page.request.get('/config.json');
  const { userPoolId, userPoolClientId } = (await response.json()) as {
    userPoolId: string;
    userPoolClientId: string;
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

  // Where Amplify looks for a session. Only the first page gets it, so signing out lasts.
  const prefix = `CognitoIdentityServiceProvider.${userPoolClientId}`;
  await page.goto('/');
  await page.evaluate(
    (entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    },
    {
      [`${prefix}.LastAuthUser`]: email,
      [`${prefix}.${email}.accessToken`]: AccessToken,
      [`${prefix}.${email}.idToken`]: IdToken,
      [`${prefix}.${email}.refreshToken`]: RefreshToken,
      [`${prefix}.${email}.clockDrift`]: '0',
    },
  );
  await page.reload();
}
