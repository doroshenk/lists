import type { LiveClient } from './live';

/** The parts of a WebSocket this uses. */
export interface LiveSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onclose: (() => void) | null;
  send: (text: string) => void;
  close: () => void;
}

interface LiveOptions {
  /** Finds out where to connect, and what shows the API who is asking. */
  prepare: () => Promise<{ url: string; authorization: object }>;
  openSocket: (url: string) => LiveSocket;
  /** From 0 to 1, so that phones which lost the API together do not all come back at once. */
  random: () => number;
}

export interface LiveConnection extends LiveClient {
  /** Call when there is a signal again, or the app is back on the screen. */
  wake: () => void;
}

interface Message {
  type: string;
  id?: string;
  payload?: { connectionTimeoutMs?: number };
}

const FIRST_WAIT = 1_000;
const LONGEST_WAIT = 30_000;
/** How long the API has to start talking. After that it says how often it will. */
const PATIENCE = 15_000;
/** The API says something every minute, so after this the connection has probably gone. */
const QUIET = 90_000;

const LIST = 'subscription ListChanged($listId: ID!) { listChanged(listId: $listId) { listId } }';
const MY_LISTS =
  'subscription MyListsChanged($userId: ID!) { myListsChanged(userId: $userId) { userId } }';

interface Watch {
  query: string;
  variables: object;
  onChange: () => void;
}

/**
 * A connection to AppSync that is open while something is being watched, and comes back by itself.
 * The messages are AppSync's:
 * https://docs.aws.amazon.com/appsync/latest/devguide/real-time-websocket-client.html
 */
export function createLive({ prepare, openSocket, random }: LiveOptions): LiveConnection {
  const watches = new Map<string, Watch>();
  let lastId = 0;
  /** The current try at connecting. Whatever an older one does is ignored. */
  let attempt:
    { socket?: LiveSocket; ready: boolean; heardAt: number; patience: number } | undefined;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  const hangUp = () => {
    const socket = attempt?.socket;
    attempt = undefined;
    clearTimeout(retry);
    clearTimeout(watchdog);
    retry = undefined;
    socket?.close();
  };

  const lost = (which: typeof attempt) => {
    if (!which || which !== attempt) return;
    hangUp();
    const wait = Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** failures);
    failures += 1;
    retry = setTimeout(() => void connect(), wait * (0.5 + random() / 2));
  };

  const heard = (which: NonNullable<typeof attempt>) => {
    which.heardAt = Date.now();
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      lost(which);
    }, which.patience);
  };

  const connect = async () => {
    hangUp();
    const mine: NonNullable<typeof attempt> = {
      ready: false,
      heardAt: Date.now(),
      patience: PATIENCE,
    };
    attempt = mine;
    heard(mine);
    try {
      const { url } = await prepare();
      if (attempt !== mine) return;
      const socket = openSocket(url);
      mine.socket = socket;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'connection_init' }));
      };
      socket.onmessage = ({ data }) => {
        if (attempt === mine) hear(mine, data);
      };
      socket.onclose = () => {
        lost(mine);
      };
    } catch {
      lost(mine);
    }
  };

  const hear = (mine: NonNullable<typeof attempt>, data: string) => {
    const { type, id, payload } = JSON.parse(data) as Message;
    const watch = watches.get(id ?? '');
    switch (type) {
      case 'connection_ack':
        mine.ready = true;
        mine.patience = payload?.connectionTimeoutMs ?? PATIENCE;
        for (const each of watches.keys()) void ask(each);
        break;
      case 'start_ack':
        failures = 0;
        // Something may have changed before it was listening.
        watch?.onChange();
        break;
      case 'data':
        watch?.onChange();
        break;
      case 'complete':
        // They have been taken off the list, but may be let back in while it is open. The wait is
        // so that this cannot go round and round.
        if (watch && id !== undefined)
          setTimeout(() => {
            if (attempt === mine) void ask(id);
          }, LONGEST_WAIT);
        break;
      case 'error':
        // They are not on that list, which whoever is showing it will find out by loading it.
        if (watch && data.includes('LIST_NOT_FOUND')) {
          watch.onChange();
          break;
        }
        lost(mine);
        return;
      case 'connection_error':
        lost(mine);
        return;
    }
    heard(mine);
  };

  /** Asks to hear about what is being watched. */
  const ask = async (id: string) => {
    const mine = attempt;
    if (!mine?.ready) return;
    try {
      // The one from when it connected may be out of date.
      const { authorization } = await prepare();
      const watch = watches.get(id);
      if (attempt !== mine || !watch) return;
      const { query, variables } = watch;
      const data = JSON.stringify({ query, variables });
      mine.socket?.send(
        JSON.stringify({ id, type: 'start', payload: { data, extensions: { authorization } } }),
      );
    } catch {
      lost(mine);
    }
  };

  const watch = (what: Watch) => {
    lastId += 1;
    const id = String(lastId);
    watches.set(id, what);
    if (attempt) void ask(id);
    else if (retry === undefined) void connect();

    return () => {
      if (!watches.delete(id)) return;
      if (watches.size === 0) {
        hangUp();
        failures = 0;
      } else if (attempt?.ready) attempt.socket?.send(JSON.stringify({ id, type: 'stop' }));
    };
  };

  return {
    watchList: (listId, onChange) => watch({ query: LIST, variables: { listId }, onChange }),

    watchMyLists: (userId, onChange) => watch({ query: MY_LISTS, variables: { userId }, onChange }),

    wake() {
      if (watches.size === 0) return;
      if (attempt && Date.now() - attempt.heardAt < QUIET) return;
      failures = 0;
      void connect();
    },
  };
}
