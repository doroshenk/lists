import { makePublisher } from './publisher';
import { makeSignedPost } from './signed-post';

// Lambda sets these.
const env = (name: string): string => process.env[name] ?? '';

export const handler = makePublisher(
  makeSignedPost({
    url: env('GRAPHQL_URL'),
    region: env('AWS_REGION'),
    credentials: {
      accessKeyId: env('AWS_ACCESS_KEY_ID'),
      secretAccessKey: env('AWS_SECRET_ACCESS_KEY'),
      sessionToken: env('AWS_SESSION_TOKEN'),
    },
    fetch,
  }),
);
