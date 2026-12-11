import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import type { TestUser } from './test-user';

/** The one list on dev these tests may add people to. infra/src/api-stack.ts has it too. */
export const TEST_LIST_ID = '00000000-0000-4000-8000-000000000e2e';

/** Puts someone on the test list as an ordinary member, straight into dev's table. */
export async function joinTestList(user: TestUser): Promise<void> {
  const region = 'us-east-2';
  const { Parameter } = await new SSMClient({ region }).send(
    new GetParameterCommand({ Name: '/lists/table-name' }),
  );
  if (!Parameter?.Value) throw new Error('Dev has not said what its table is called');

  const list = `LIST#${TEST_LIST_ID}`;
  const id = userId(user);
  await new DynamoDBClient({ region }).send(
    new PutItemCommand({
      TableName: Parameter.Value,
      Item: {
        pk: { S: list },
        sk: { S: `MEMBER#${id}` },
        gsi1pk: { S: `USER#${id}` },
        gsi1sk: { S: list },
        role: { S: 'member' },
        joinedAt: { N: String(Date.now()) },
      },
    }),
  );
}

export function userId({ accessToken }: TestUser): string {
  const payload = Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString();
  return (JSON.parse(payload) as { sub: string }).sub;
}
