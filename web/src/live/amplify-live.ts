import { Amplify } from 'aws-amplify';
import { fetchAuthSession } from 'aws-amplify/auth';
import { createLive, type LiveSocket } from './connection';
import type { LiveClient } from './live';
import { realtime } from './realtime-url';

/** Live updates from the API, as the signed-in person. */
export function createAmplifyLive(): LiveClient {
  const live = createLive({
    prepare: async () => {
      const token = (await fetchAuthSession()).tokens?.accessToken.toString();
      const endpoint = Amplify.getConfig().API?.GraphQL?.endpoint;
      if (!token || !endpoint) throw new Error('Nobody is signed in');
      return realtime(endpoint, token);
    },
    openSocket: (url) => new WebSocket(url, 'graphql-ws') as LiveSocket,
    random: Math.random,
  });
  window.addEventListener('online', live.wake);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') live.wake();
  });
  return live;
}
