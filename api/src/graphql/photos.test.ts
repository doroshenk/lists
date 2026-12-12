import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { s3Photos } from './photos';

const client = new S3Client({
  region: 'us-east-2',
  credentials: { accessKeyId: 'id', secretAccessKey: 'secret', sessionToken: 'token' },
});
const photos = s3Photos(client, 'bucket');
const s3 = () => vi.spyOn(client, 'send') as unknown as ReturnType<typeof vi.fn>;
const failWith = (name: string) => Object.assign(new Error(name), { name });
/** What S3 answers when asked for the start of a file. */
const startingWith = (...bytes: number[]) => ({
  ETag: '"abc"',
  Body: { transformToByteArray: () => Promise.resolve(new Uint8Array(bytes)) },
});
const JPEG = [0xff, 0xd8, 0xff];

describe('starting an upload', () => {
  const start = async () => {
    const { url, fields } = await photos.startUpload('uploads/ann/1');
    const values = Object.fromEntries(fields.map(({ name, value }) => [name, value]));
    const policy = JSON.parse(atob(values.Policy ?? '')) as {
      expiration: string;
      conditions: unknown[];
    };
    return { url, values, policy };
  };

  it('gives what a form must send, and where', async () => {
    const { url, values } = await start();

    expect(url).toBe('https://bucket.s3.us-east-2.amazonaws.com/');
    expect(values).toMatchObject({ key: 'uploads/ann/1', 'Content-Type': 'image/jpeg' });
  });

  it('lets in one photo, of 2 MB at most, under that name', async () => {
    const { conditions } = (await start()).policy;

    expect(conditions).toContainEqual(['content-length-range', 1, 2 * 1024 * 1024]);
    expect(conditions).toContainEqual({ 'Content-Type': 'image/jpeg' });
    expect(conditions).toContainEqual({ key: 'uploads/ann/1' });
  });

  it('runs out after five minutes', async () => {
    const minutes = (Date.parse((await start()).policy.expiration) - Date.now()) / 60_000;

    expect(minutes).toBeGreaterThan(4.9);
    expect(minutes).toBeLessThanOrEqual(5);
  });
});

describe('viewing', () => {
  it('gives a signed link to one photo, good for 15 minutes', async () => {
    const url = new URL(await photos.viewUrl('photos/l/i/1'));

    expect(url.origin + url.pathname).toBe(
      'https://bucket.s3.us-east-2.amazonaws.com/photos/l/i/1',
    );
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
  });
});

describe('copying', () => {
  it('copies a photo within the bucket, once it has seen that it is a JPEG', async () => {
    const send = s3()
      .mockResolvedValueOnce(startingWith(...JPEG))
      .mockResolvedValueOnce({});

    expect(await photos.copy('uploads/ann/1', 'photos/l/i/1')).toBe(true);
    const looked = send.mock.calls[0]?.[0] as GetObjectCommand;
    expect(looked).toBeInstanceOf(GetObjectCommand);
    expect(looked.input).toEqual({ Bucket: 'bucket', Key: 'uploads/ann/1', Range: 'bytes=0-2' });
    const command = send.mock.calls[1]?.[0] as CopyObjectCommand;
    expect(command).toBeInstanceOf(CopyObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'bucket',
      CopySource: 'bucket/uploads/ann/1',
      Key: 'photos/l/i/1',
      CopySourceIfMatch: '"abc"',
    });
  });

  it('copies nothing if the upload is replaced after it was looked at', async () => {
    s3()
      .mockResolvedValueOnce(startingWith(...JPEG))
      .mockRejectedValueOnce(failWith('PreconditionFailed'));

    expect(await photos.copy('uploads/ann/1', 'photos/l/i/1')).toBe(false);
  });

  it.each([
    ['a PNG', [0x89, 0x50, 0x4e]],
    ['text', [0x68, 0x69]],
  ])('treats %s as no photo, and copies nothing', async (_, bytes) => {
    const send = s3().mockResolvedValueOnce(startingWith(...bytes));

    expect(await photos.copy('uploads/ann/1', 'photos/l/i/1')).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('says so if there is no such photo', async () => {
    s3().mockRejectedValueOnce(failWith('NoSuchKey'));

    expect(await photos.copy('uploads/ann/1', 'photos/l/i/1')).toBe(false);
  });

  it('fails if S3 does', async () => {
    s3().mockRejectedValueOnce(failWith('AccessDenied'));

    await expect(photos.copy('uploads/ann/1', 'photos/l/i/1')).rejects.toThrow('AccessDenied');
  });
});

describe('deleting', () => {
  it('deletes photos', async () => {
    const send = s3().mockResolvedValueOnce({});

    await photos.delete(['a', 'b']);

    const command = send.mock.calls[0]?.[0] as DeleteObjectsCommand;
    expect(command).toBeInstanceOf(DeleteObjectsCommand);
    expect(command.input.Bucket).toBe('bucket');
    expect(command.input.Delete?.Objects).toEqual([{ Key: 'a' }, { Key: 'b' }]);
  });

  it('fails if any of them could not be deleted', async () => {
    s3().mockResolvedValueOnce({ Errors: [{ Key: 'b', Code: 'InternalError' }] });

    await expect(photos.delete(['a', 'b'])).rejects.toThrow('InternalError');
  });

  it('asks S3 for nothing when there is nothing to delete', async () => {
    const send = s3().mockClear();

    await photos.delete([]);

    expect(send).not.toHaveBeenCalled();
  });
});
