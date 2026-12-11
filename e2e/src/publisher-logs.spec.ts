import { expect, test } from '@playwright/test';
import { kindOf } from './dev/publisher-logs';

test("what is printed from dev's logs says what kind of error it was, and no more", () => {
  for (const [line, printed] of [
    [
      '{"errorType":"Error","errorMessage":"AppSync answered 403","stack":["at /var/task/x.js"]}',
      'errorType Error, AppSync answered 403',
    ],
    [
      String.raw`{"errorType":"Error","errorMessage":"AppSync refused: [{\"errorType\":\"Unauthorized\",\"message\":\"Not Authorized to access publishListChange on type Mutation\"}]"}`,
      'errorType Error, errorType Unauthorized, AppSync refused, Not Authorized to access publishListChange on type Mutation',
    ],
    ['User: arn:aws:sts::111111111111:assumed-role/x/y did', 'Something else'],
    ['https://abc123.example.com/graphql someone@example.com', 'Something else'],
    ['No list called Groceries (3f2b8c1e-9d4a-4e6f-8a7b-1c2d3e4f5a6b)', 'Something else'],
  ] as const)
    expect(kindOf(line)).toBe(printed);
});
