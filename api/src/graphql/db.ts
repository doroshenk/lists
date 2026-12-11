import type { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

/** The app's one table, and the few things done to it. */
export interface Db {
  tableName: string;
  client: {
    send(command: GetCommand): Promise<{ Item?: Record<string, unknown> | undefined }>;
    send(command: UpdateCommand): Promise<unknown>;
  };
}
