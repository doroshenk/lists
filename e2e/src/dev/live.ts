import { kindOf } from './publisher-logs';
import type { TestUser } from './test-user';

interface Message {
  type: string;
  payload?: { data?: Record<string, unknown>; errors?: { message?: string; errorType?: string }[] };
}

export interface Subscription {
  /** What has arrived so far. */
  heard: Record<string, unknown>[];
  /** What else has happened since it opened, in words that anyone may read. */
  otherwise: string[];
  close: () => void;
}

/** Opens a subscription on dev's API. Rejects with what the API says if it is refused. */
export function subscribe(user: TestUser, query: string): Promise<Subscription> {
  const { host } = new URL(user.graphqlUrl);
  const authorization = { host, Authorization: user.accessToken };
  const url = new URL(user.graphqlUrl.replace('https:', 'wss:'));
  url.host = host.replace('appsync-api', 'appsync-realtime-api');
  url.searchParams.set('header', btoa(JSON.stringify(authorization)));
  url.searchParams.set('payload', btoa('{}'));

  const socket = new WebSocket(url, 'graphql-ws');
  const heard: Subscription['heard'] = [];
  const otherwise: Subscription['otherwise'] = [];
  const close = () => {
    socket.close();
  };
  const tell = (message: object) => {
    socket.send(JSON.stringify(message));
  };

  return new Promise((resolve, reject) => {
    const fail = (why: string) => {
      close();
      reject(new Error(why));
    };
    socket.addEventListener('open', () => {
      tell({ type: 'connection_init' });
    });
    socket.addEventListener('error', () => {
      fail('The connection failed');
    });
    socket.addEventListener('close', ({ code }) => {
      otherwise.push(`closed (${String(code)})`);
      fail('The connection closed');
    });
    socket.addEventListener('message', ({ data }) => {
      const { type, payload } = JSON.parse(data as string) as Message;
      // Anyone can read what the nightly run prints, so nothing the API says is repeated as it is.
      if (!['connection_ack', 'start_ack', 'ka', 'data'].includes(type))
        otherwise.push(
          `${type === 'complete' || type === 'error' ? type : 'another message'} (${kindOf(data as string)})`,
        );
      if (type === 'data' && !payload?.data) otherwise.push('data with nothing in it');
      switch (type) {
        case 'connection_ack':
          tell({
            id: '1',
            type: 'start',
            payload: {
              data: JSON.stringify({ query, variables: {} }),
              extensions: { authorization },
            },
          });
          break;
        case 'start_ack':
          resolve({ heard, otherwise, close });
          break;
        case 'data':
          if (payload?.data) heard.push(payload.data);
          break;
        case 'error':
        case 'connection_error':
          fail(JSON.stringify(payload));
          break;
      }
    });
  });
}
