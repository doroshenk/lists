import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import type { PushMessage } from './messages';

/** Asks the sender (sender.ts) to send push notifications, through its queue. */
export const makeTell =
  (client: SQSClient, queueUrl: string) =>
  async (message: PushMessage, afterSeconds = 0): Promise<void> => {
    await client.send(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(message),
        DelaySeconds: afterSeconds,
      }),
    );
  };
