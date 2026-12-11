import { CloudWatchLogsClient, FilterLogEventsCommand } from '@aws-sdk/client-cloudwatch-logs';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const region = 'us-east-2';
const TEN_MINUTES = 10 * 60 * 1000;

/**
 * What became of the function that tells people a list has changed: how often it ran lately, and
 * its errors. Anyone can read what the nightly run prints, so anything that names something in
 * the account is left out.
 */
export async function whatPublisherSaid(): Promise<string> {
  const { Parameter } = await new SSMClient({ region }).send(
    new GetParameterCommand({ Name: '/lists/publisher-logs' }),
  );
  const client = new CloudWatchLogsClient({ region });
  const lines: string[] = [];
  let nextToken: string | undefined;
  do {
    const page = await client.send(
      new FilterLogEventsCommand({
        logGroupName: Parameter?.Value,
        startTime: Date.now() - TEN_MINUTES,
        nextToken,
      }),
    );
    lines.push(...(page.events ?? []).map(({ message }) => message ?? ''));
    nextToken = page.nextToken;
  } while (nextToken);

  const runs = lines.filter((line) => line.startsWith('START')).length;
  const errors = lines.flatMap(
    (line) => /"errorMessage":"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? [],
  );
  const kinds = [...new Set(errors.map(withoutNames))].slice(0, 5);
  return [
    `The publisher ran ${String(runs)} times, with ${String(errors.length)} errors`,
    ...kinds,
  ].join('\n');
}

/** Takes out whatever names someone, or something in the account. */
export const withoutNames = (error: string): string =>
  error
    .replace(/arn:[^\s"\\]+/g, '(arn)')
    .replace(/https?:[^\s"\\]+/g, '(url)')
    .replace(/[^\s"\\@]+@[^\s"\\]+/g, '(email)')
    .replace(/[\w-]*\d[\w-]{11,}/g, '(id)')
    .slice(0, 300);
