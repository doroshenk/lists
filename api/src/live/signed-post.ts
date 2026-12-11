import { Sha256 } from '@aws-crypto/sha256-js';
import { SignatureV4 } from '@smithy/signature-v4';

interface SignedPostOptions {
  url: string;
  region: string;
  credentials: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
  fetch: typeof fetch;
}

/** Sends JSON to AppSync as this function's role, which is how AppSync knows it from a person. */
export function makeSignedPost({ url, region, credentials, fetch }: SignedPostOptions) {
  const { protocol, hostname, pathname } = new URL(url);
  const signer = new SignatureV4({ service: 'appsync', region, credentials, sha256: Sha256 });

  return async (body: string): Promise<Response> => {
    const { method, headers } = await signer.sign({
      method: 'POST',
      protocol,
      hostname,
      path: pathname,
      headers: { 'content-type': 'application/json', host: hostname },
      body,
    });
    return fetch(url, { method, headers, body });
  };
}
