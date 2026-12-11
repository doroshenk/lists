/** Where AppSync's live connection is, and what shows it who is asking. */
export function realtime(graphqlUrl: string, token: string) {
  const { host } = new URL(graphqlUrl);
  const authorization = { host, Authorization: token };
  const url = new URL(graphqlUrl.replace('appsync-api', 'appsync-realtime-api'));
  url.protocol = 'wss:';
  url.searchParams.set('header', btoa(JSON.stringify(authorization)));
  url.searchParams.set('payload', btoa('{}'));
  return { url: url.href, authorization };
}
