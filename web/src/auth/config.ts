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
  if (isComplete(saved)) {
    fresh.catch(() => undefined);
    return saved;
  }
  // An older version of the app saved fewer settings. They still open it when there is no signal.
  return isUsable(saved) ? fresh.catch(() => ({ graphqlUrl: '', ...saved })) : fresh;
}

async function fetchConfig(fetcher: (url: string) => Promise<Response>): Promise<AuthConfig> {
  const response = await fetcher('/config.json');
  const config: unknown = response.ok ? await response.json() : undefined;
  if (!isComplete(config)) throw new Error('Could not read config.json');
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  return config;
}

function readSaved(): unknown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown;
  } catch {
    return undefined;
  }
}

const hasText = (value: unknown, keys: string[]): boolean =>
  typeof value === 'object' &&
  value !== null &&
  keys.every((key) => typeof (value as Record<string, unknown>)[key] === 'string');

const isUsable = (value: unknown): value is Omit<AuthConfig, 'graphqlUrl'> =>
  hasText(value, ['userPoolId', 'userPoolClientId', 'authDomain']);

const isComplete = (value: unknown): value is AuthConfig =>
  isUsable(value) && hasText(value, ['graphqlUrl']);
