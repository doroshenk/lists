import { expect, test } from '@playwright/test';
import { withoutNames } from './dev/publisher-logs';

test("what is printed from dev's logs names nobody, and nothing in the account", () => {
  for (const [error, printed] of [
    ['User: arn:aws:sts::111111111111:assumed-role/x/y may not', 'User: (arn) may not'],
    ['Cannot reach https://abc123.example.com/graphql now', 'Cannot reach (url) now'],
    ['In account 111111111111 here', 'In account (id) here'],
    ['No list 3f2b8c1e-9d4a-4e6f-8a7b-1c2d3e4f5a6b there', 'No list (id) there'],
    ['Sent by someone@example.com again', 'Sent by (email) again'],
    ['AppSync answered 403', 'AppSync answered 403'],
  ] as const)
    expect(withoutNames(error)).toBe(printed);
});
