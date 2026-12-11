import type { AttributeValue, DynamoDBRecord } from 'aws-lambda';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCleaner } from './cleaner';

const deleted = vi.fn<(names: string[]) => Promise<void>>();
const clean = makeCleaner({ delete: deleted });
beforeEach(() => {
  deleted.mockReset().mockResolvedValue();
});

type Image = Record<string, AttributeValue>;
/** An item's row with this photo, or with it taken off, or that never had one. */
const item = (photo?: AttributeValue): Image => ({
  fields: { M: { name: { M: {} }, ...(photo && { photo: { M: { value: photo } } }) } },
});
const P1 = item({ S: 'p1' });
const change = (
  OldImage: Image | undefined,
  NewImage: Image | undefined,
  sk = 'ITEM#milk',
): DynamoDBRecord => ({
  dynamodb: {
    Keys: { pk: { S: 'LIST#l1' }, sk: { S: sk } },
    ...(OldImage && { OldImage }),
    ...(NewImage && { NewImage }),
  },
});
const cleaned = async (...Records: DynamoDBRecord[]) => {
  await clean({ Records });
  return deleted.mock.calls.flatMap(([names]) => names);
};

describe('photo cleaner', () => {
  it.each([
    ['its item has expired, or its list has been deleted', undefined],
    ['its item was deleted or cleared, leaving a marker', { fields: { M: {} } }],
    ['it was taken off', item({ NULL: true })],
    ['another took its place', item({ S: 'p2' })],
  ])('deletes a photo once %s', async (_, after) => {
    expect(await cleaned(change(P1, after))).toEqual(['photos/l1/milk/p1']);
  });

  it.each([
    ['an item keeps its photo', P1, P1],
    ['an item gets a photo', item(), P1],
    ['an item that had none goes', item(), undefined],
    ['an item whose photo was taken off goes', item({ NULL: true }), undefined],
    ['an item is added', undefined, item()],
  ])('deletes nothing when %s', async (_, before, after) => {
    expect(await cleaned(change(before, after))).toEqual([]);
  });

  it('pays no attention to other rows', async () => {
    expect(await cleaned(change(P1, undefined, 'META'), {})).toEqual([]);
  });

  it('deletes many at once', async () => {
    expect(await cleaned(change(P1, undefined), change(P1, undefined, 'ITEM#eggs'))).toEqual([
      'photos/l1/milk/p1',
      'photos/l1/eggs/p1',
    ]);
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('fails if S3 does, so that it is tried again', async () => {
    deleted.mockRejectedValueOnce(new Error('S3 is down'));

    await expect(clean({ Records: [change(P1, undefined)] })).rejects.toThrow('S3 is down');
  });
});
