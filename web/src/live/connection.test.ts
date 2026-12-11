import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLive, type LiveSocket } from './connection';

class FakeSocket implements LiveSocket {
  sent: { id?: string; type: string; payload?: unknown }[] = [];
  closed = false;
  onopen: LiveSocket['onopen'] = null;
  onmessage: LiveSocket['onmessage'] = null;
  onclose: LiveSocket['onclose'] = null;

  constructor(readonly url: string) {}
  send(text: string) {
    this.sent.push(JSON.parse(text) as FakeSocket['sent'][number]);
  }
  close() {
    this.closed = true;
  }
  say(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** The ids of the subscriptions asked for. */
  started() {
    return this.sent.filter(({ type }) => type === 'start').map(({ id }) => id ?? '');
  }
}

let sockets: FakeSocket[];
let prepare: ReturnType<typeof vi.fn<() => Promise<{ url: string; authorization: object }>>>;
const start = () =>
  createLive({
    prepare,
    openSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    random: () => 1,
  });

/** The newest socket. */
const socket = () => {
  const last = sockets.at(-1);
  if (!last) throw new Error('No socket was opened');
  return last;
};
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const ready = async () => {
  await tick();
  socket().onopen?.();
  socket().say({ type: 'connection_ack', payload: { connectionTimeoutMs: 300_000 } });
  await tick();
};
/** Everything up to hearing about changes. */
const accepted = async () => {
  await ready();
  for (const id of socket().started()) socket().say({ type: 'start_ack', id });
};

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  prepare = vi.fn(() =>
    Promise.resolve({ url: 'wss://example.com/', authorization: { Authorization: 'token' } }),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

describe('watching a list', () => {
  it('asks to hear about it', async () => {
    start().watchList('l1', vi.fn());
    await ready();

    expect(socket().url).toBe('wss://example.com/');
    expect(socket().sent[0]).toEqual({ type: 'connection_init' });
    const { type, payload } = socket().sent[1] as {
      type: string;
      payload: { data: string; extensions: object };
    };
    expect(type).toBe('start');
    expect(JSON.parse(payload.data)).toMatchObject({
      query: expect.stringContaining('listChanged') as unknown,
      variables: { listId: 'l1' },
    });
    expect(payload.extensions).toEqual({ authorization: { Authorization: 'token' } });
  });

  it('says when it changes', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await accepted();
    onChange.mockClear();
    socket().say({ type: 'data', id: socket().started()[0], payload: { data: {} } });

    expect(onChange).toHaveBeenCalledOnce();
  });

  it('says so once it is listening, for anything that changed in the meantime', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await ready();
    expect(onChange).not.toHaveBeenCalled();
    socket().say({ type: 'start_ack', id: socket().started()[0] });

    expect(onChange).toHaveBeenCalledOnce();
  });

  it('takes no notice of anything else', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await ready();
    socket().say({ type: 'ka' });
    socket().say({ type: 'data', id: 'another' });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('shares one connection between lists', async () => {
    const live = start();
    const first = vi.fn();
    const second = vi.fn();
    live.watchList('l1', first);
    await accepted();
    live.watchList('l2', second);
    await tick();
    expect(sockets).toHaveLength(1);
    first.mockClear();
    socket().say({ type: 'data', id: socket().started()[1] });

    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });

  it('stops', async () => {
    const live = start();
    const onChange = vi.fn();
    const stop = live.watchList('l1', onChange);
    live.watchList('l2', vi.fn());
    await accepted();
    onChange.mockClear();
    const [id] = socket().started();
    stop();
    socket().say({ type: 'data', id });

    expect(onChange).not.toHaveBeenCalled();
    expect(socket().sent.at(-1)).toEqual({ type: 'stop', id });
    expect(socket().closed).toBe(false);
  });

  it('hangs up when nothing is being watched, and can start again', async () => {
    const live = start();
    live.watchList('l1', vi.fn())();
    await tick();
    expect(sockets).toHaveLength(0);

    const stop = live.watchList('l1', vi.fn());
    await accepted();
    stop();
    stop();
    expect(socket().closed).toBe(true);
    socket().onclose?.();
    await tick(60_000);
    expect(sockets).toHaveLength(1);

    live.watchList('l1', vi.fn());
    await tick();
    expect(sockets).toHaveLength(2);
  });

  it('does not ask about a list that is closed while it is getting ready', async () => {
    const live = start();
    live.watchList('l1', vi.fn());
    await accepted();
    live.watchList('l2', vi.fn())();
    await tick();

    expect(socket().started()).toHaveLength(1);
  });

  it('has the list checked, and does not ask again, when they are not on it', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await ready();
    socket().say({
      type: 'error',
      id: socket().started()[0],
      payload: { errors: [{ message: 'Connection failed: {"message":"LIST_NOT_FOUND"}' }] },
    });
    await tick(60_000);

    expect(onChange).toHaveBeenCalledOnce();
    expect(sockets).toHaveLength(1);
  });

  it('asks again when the API ends it, in case they are only just back on the list', async () => {
    start().watchList('l1', vi.fn());
    await accepted();
    const [id] = socket().started();
    socket().say({ type: 'complete', id });
    await tick(30_000);

    expect(socket().started()).toEqual([id, id]);
    expect(sockets).toHaveLength(1);
  });

  it('does not ask again and again when the API keeps ending it', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await accepted();
    onChange.mockClear();
    const [id] = socket().started();
    for (let i = 0; i < 5; i += 1) {
      socket().say({ type: 'complete', id });
      await tick(29_999);
      expect(socket().started()).toHaveLength(i + 1);
      await tick(1);
      expect(socket().started()).toHaveLength(i + 2);
      socket().say({ type: 'start_ack', id });
    }

    expect(onChange).toHaveBeenCalledTimes(5);
  });

  it('does not ask twice after connecting again meanwhile', async () => {
    start().watchList('l1', vi.fn());
    await accepted();
    const [id] = socket().started();
    socket().say({ type: 'complete', id });
    socket().onclose?.();
    await tick(1_000);
    await accepted();
    await tick(60_000);

    expect(sockets).toHaveLength(2);
    expect(socket().started()).toEqual([id]);
  });

  it('does not ask again when it ended it itself', async () => {
    const live = start();
    live.watchList('l2', vi.fn());
    const stop = live.watchList('l1', vi.fn());
    await accepted();
    stop();
    socket().say({ type: 'complete', id: socket().started()[1] });
    await tick(60_000);

    expect(socket().started()).toHaveLength(2);
  });
});

describe('watching which lists someone is on', () => {
  it('says when that changes', async () => {
    const onChange = vi.fn();
    start().watchMyLists('u1', onChange);
    await accepted();
    onChange.mockClear();
    const { payload } = socket().sent[1] as { payload: { data: string } };
    expect(JSON.parse(payload.data)).toMatchObject({
      query: expect.stringContaining('myListsChanged') as unknown,
      variables: { userId: 'u1' },
    });
    socket().say({ type: 'data', id: socket().started()[0] });

    expect(onChange).toHaveBeenCalledOnce();
  });
});

describe('losing the connection', () => {
  it('connects again, and says the list may have changed', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await accepted();
    onChange.mockClear();
    socket().onclose?.();
    await tick(1_000);
    expect(sockets).toHaveLength(2);
    await accepted();

    expect(onChange).toHaveBeenCalledOnce();
  });

  it('waits longer each time, up to 30 seconds, until it works', async () => {
    start().watchList('l1', vi.fn());
    await tick();
    for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
      const before = sockets.length;
      socket().onclose?.();
      await tick(seconds * 1000 - 1);
      expect(sockets).toHaveLength(before);
      await tick(1);
      expect(sockets).toHaveLength(before + 1);
    }
    await accepted();
    socket().onclose?.();
    await tick(1_000);

    expect(sockets).toHaveLength(9);
  });

  it('tries again when it cannot get ready', async () => {
    prepare.mockRejectedValueOnce(new Error('no signal'));
    start().watchList('l1', vi.fn());
    await tick(1_000);

    expect(sockets).toHaveLength(1);
  });

  it('tries again when it can no longer show who is asking', async () => {
    const live = start();
    live.watchList('l1', vi.fn());
    await accepted();
    prepare.mockRejectedValueOnce(new Error('no signal'));
    live.watchList('l2', vi.fn());
    await tick(1_000);

    expect(sockets).toHaveLength(2);
    await ready();
    expect(socket().started()).toHaveLength(2);
  });

  it.each([{ type: 'connection_error' }, { type: 'error', payload: { errors: [{}] } }])(
    'tries again when it is refused (%j)',
    async (message) => {
      start().watchList('l1', vi.fn());
      await ready();
      socket().say(message);
      expect(socket().closed).toBe(true);
      await tick(1_000);

      expect(sockets).toHaveLength(2);
    },
  );

  it('waits longer each time it is refused, even though it connects', async () => {
    start().watchList('l1', vi.fn());
    for (const seconds of [1, 2, 4]) {
      await ready();
      socket().say({ type: 'error', payload: {} });
      await tick(seconds * 1000 - 1);
      const before = sockets.length;
      await tick(1);
      expect(sockets).toHaveLength(before + 1);
    }
  });

  it('gives up on a connection that says nothing', async () => {
    start().watchList('l1', vi.fn());
    await tick();
    await tick(16_000);
    expect(sockets).toHaveLength(2);
    await accepted();
    await tick(299_000);
    socket().say({ type: 'ka' });
    await tick(299_000);
    expect(sockets).toHaveLength(2);
    await tick(2_000);

    expect(sockets).toHaveLength(3);
  });

  it('takes no notice of an old connection', async () => {
    const onChange = vi.fn();
    start().watchList('l1', onChange);
    await ready();
    const old = socket();
    const [id] = old.started();
    old.onclose?.();
    await tick(1_000);
    await ready();
    old.say({ type: 'start_ack', id });
    old.onclose?.();
    await tick(60_000);

    expect(onChange).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(2);
  });
});

describe('waking up', () => {
  it('connects at once, rather than waiting', async () => {
    const live = start();
    live.watchList('l1', vi.fn());
    await tick();
    socket().onclose?.();
    live.wake();
    await tick();
    expect(sockets).toHaveLength(2);
    await tick(1_000);

    expect(sockets).toHaveLength(2);
  });

  it('connects again if nothing has been heard for a while, as the phone may have slept', async () => {
    const live = start();
    live.watchList('l1', vi.fn());
    await accepted();
    await tick(60_000);
    live.wake();
    await tick();
    expect(sockets).toHaveLength(1);
    await tick(40_000);
    live.wake();
    await tick();

    expect(sockets).toHaveLength(2);
    expect(sockets[0]?.closed).toBe(true);
  });

  it('does nothing when nothing is being watched', async () => {
    start().wake();
    await tick();

    expect(sockets).toHaveLength(0);
  });
});
