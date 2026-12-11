import { S3Client } from '@aws-sdk/client-s3';
import { s3Photos } from '../graphql/photos';
import { makeCleaner } from './cleaner';

export const handler = makeCleaner(s3Photos(new S3Client({}), process.env.PHOTO_BUCKET ?? ''));
