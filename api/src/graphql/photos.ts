import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const MAX_BYTES = 2 * 1024 * 1024;
const UPLOAD_SECONDS = 5 * 60;
const VIEW_SECONDS = 15 * 60;
/** The app makes every photo a JPEG before it uploads it. */
const TYPE = 'image/jpeg';

/** Where a form sends a photo, and what it sends along with it. */
export interface UploadForm {
  url: string;
  fields: { name: string; value: string }[];
}

/** The bucket photos are in, and the few things done to it. */
export interface Photos {
  /** Lets whoever has the form upload one photo, under this name, for five minutes. */
  startUpload(name: string): Promise<UploadForm>;
  /** A link to a photo that works for 15 minutes, for whoever has it. */
  viewUrl(name: string): Promise<string>;
  /** Whether there was a photo to copy. */
  copy(from: string, to: string): Promise<boolean>;
  /** It is fine if some have already gone. */
  delete(names: string[]): Promise<void>;
}

/** What photos are called in the bucket. infra/src/photos-stack.ts has how these names start. */
export const uploadName = (userId: string, photoId: string): string =>
  `uploads/${userId}/${photoId}`;
export const photoName = (listId: string, itemId: string, photoId: string): string =>
  `photos/${listId}/${itemId}/${photoId}`;

export const s3Photos = (client: S3Client, bucket: string): Photos => ({
  async startUpload(name) {
    const { url, fields } = await createPresignedPost(client, {
      Bucket: bucket,
      Key: name,
      Expires: UPLOAD_SECONDS,
      Fields: { 'Content-Type': TYPE },
      Conditions: [['content-length-range', 1, MAX_BYTES], { 'Content-Type': TYPE }],
    });
    return { url, fields: Object.entries(fields).map(([key, value]) => ({ name: key, value })) };
  },

  viewUrl: (name) =>
    getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: name }), {
      expiresIn: VIEW_SECONDS,
    }),

  async copy(from, to) {
    try {
      await client.send(
        new CopyObjectCommand({ Bucket: bucket, CopySource: `${bucket}/${from}`, Key: to }),
      );
      return true;
    } catch (error) {
      if (error instanceof Error && error.name === 'NoSuchKey') return false;
      throw error;
    }
  },

  async delete(names) {
    if (names.length === 0) return;
    const { Errors } = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: names.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    const [failure] = Errors ?? [];
    if (failure) throw new Error(`Could not delete a photo: ${String(failure.Code)}`);
  },
});
