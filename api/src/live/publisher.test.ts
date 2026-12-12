import type { DynamoDBRecord, DynamoDBStreamEvent } from 'aws-lambda';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makePublisher } from './publisher';

const send = vi.fn<(body: string) => Promise<Response>>();
const publish = makePublisher(send);

const ok = () => Promise.resolve(Response.json({ data: {} }));
beforeEach(() => {
  send.mockReset().mockImplementation(ok);
});

const change = (pk: string, sk: string, images: object = {}): DynamoDBRecord => ({
  dynamodb: { Keys: { pk: { S: pk }, sk: { S: sk } }, ...images },
});
const event = (...Records: DynamoDBRecord[]): DynamoDBStreamEvent => ({ Records });
const sent = () =>
  send.mock.calls.map(
    ([body]) => JSON.parse(body) as { query: string; variables: Record<string, string> },
  );
/** What it sent with one of its mutations. */
const sentWith = (mutation: string) =>
  sent()
    .filter(({ query }) => query.includes(mutation))
    .map(({ variables }) => variables);
/** The lists it said had changed. */
const told = () => sentWith('publishListChange').map(({ listId }) => listId);
/** Whose lists it said had changed. */
const toldPeople = () => sentWith('publishMyListsChange').map(({ userId }) => userId);

describe('publisher', () => {
  it.each([{ data: { publishListChange: null } }, { data: null }, {}])(
    'fails if AppSync answers but passes nothing on (%j)',
    async (answer) => {
      send.mockResolvedValue(Response.json(answer));

      await expect(publish(event(change('LIST#l1', 'META')))).rejects.toThrow(
        'AppSync published nothing',
      );
    },
  );

  it.each(['META', 'MEMBER#ann', 'ITEM#milk'])(
    'says a list changed when its %s does',
    async (sk) => {
      await publish(event(change('LIST#l1', sk)));

      expect(told()).toEqual(['l1']);
      expect(send.mock.calls[0]?.[0]).toContain('publishListChange');
    },
  );

  it.each(['NewImage', 'OldImage'])(
    'says a list changed when an invite to it does',
    async (image) => {
      await publish(
        event(change('INVITE#abc', 'INVITE', { [image]: { gsi1pk: { S: 'LIST#l1' } } })),
      );

      expect(told()).toEqual(['l1']);
    },
  );

  it('says so once for each list, however much changed', async () => {
    await publish(
      event(
        change('LIST#l1', 'ITEM#milk'),
        change('LIST#l2', 'ITEM#nails'),
        change('LIST#l1', 'META'),
      ),
    );

    expect(told()).toEqual(['l1', 'l2']);
  });

  it('tells someone who joins or leaves a list that theirs have changed', async () => {
    await publish(
      event(
        change('LIST#l1', 'MEMBER#ann'),
        change('LIST#l2', 'MEMBER#ann'),
        change('LIST#l2', 'MEMBER#bob'),
        change('LIST#l2', 'ITEM#milk'),
      ),
    );

    expect(told()).toEqual(['l1', 'l2']);
    expect(toldPeople()).toEqual(['ann', 'bob']);
  });

  it('stops telling someone who is no longer on the list, once they know', async () => {
    await publish(event({ ...change('LIST#l1', 'MEMBER#ann'), eventName: 'REMOVE' }));

    expect(sentWith('publishRemoval')).toEqual([{ listId: 'l1', userId: 'ann' }]);
    expect(sent()[0]?.query).toContain('publishListChange');
  });

  it.each(['INSERT', 'MODIFY'] as const)(
    'goes on telling them otherwise (%s)',
    async (eventName) => {
      await publish(event({ ...change('LIST#l1', 'MEMBER#ann'), eventName }));

      expect(sentWith('publishRemoval')).toEqual([]);
    },
  );

  it('says nothing about what is on the list', async () => {
    await publish(event(change('LIST#l1', 'ITEM#milk', { NewImage: { name: { S: 'A secret' } } })));

    expect(send.mock.calls[0]?.[0]).not.toContain('secret');
  });

  it.each(['INSERT', 'MODIFY', 'REMOVE'] as const)(
    'says nothing when the count of adds people are to be told about changes (%s)',
    async (eventName) => {
      await publish(event({ ...change('LIST#l1', 'ADDS'), eventName }));

      expect(send).not.toHaveBeenCalled();
    },
  );

  it('says nothing about anything else', async () => {
    await publish(event(change('USER#ann', 'PROFILE'), change('INVITE#abc', 'INVITE'), {}));

    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['refused', () => Promise.resolve(new Response('no', { status: 403 }))],
    ['answered with errors', () => Promise.resolve(Response.json({ errors: [{ message: 'no' }] }))],
    ['unanswered', () => Promise.reject(new TypeError('fetch failed'))],
  ])('fails when it is %s, so that it is tried again', async (_, answer) => {
    send.mockImplementationOnce(answer);

    await expect(publish(event(change('LIST#l1', 'META')))).rejects.toThrow();
  });
});
