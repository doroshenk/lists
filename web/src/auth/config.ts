/** Which Cognito pool to sign in to, and where the API is. Each deploy writes it to /config.json (infra's WebStack). */
export interface AuthConfig {
  userPoolId: string;
  userPoolClientId: string;
  authDomain: string;
  graphqlUrl: string;
}

const STORAGE_KEY = 'lists-config';

/**
 * Loads the settings. A copy is saved so the app opens with no signal; it is used straight away
 * and refreshed behind the scenes for next time.
 */
export async function loadConfig(
  fetcher: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<AuthConfig> {
  const fresh = fetchConfig(fetcher);
  const saved = readSaved();
  if (!saved) return fresh;
  fresh.catch(() => undefined);
  return saved;
}

async function fetchConfig(fetcher: (url: string) => Promise<Response>): Promise<AuthConfig> {
  const response = await fetcher('/config.json');
  const config: unknown = response.ok ? await response.json() : undefined;
  if (!isConfig(config)) throw new Error('Could not read config.json');
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  return config;
}

function readSaved(): AuthConfig | undefined {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return isConfig(saved) ? saved : undefined;
  } catch {
    return undefined;
  }
}

const isConfig = (value: unknown): value is AuthConfig =>
  typeof value === 'object' &&
  value !== null &&
  ['userPoolId', 'userPoolClientId', 'authDomain', 'graphqlUrl'].every(
    (key) => typeof (value as Record<string, unknown>)[key] === 'string',
  );
