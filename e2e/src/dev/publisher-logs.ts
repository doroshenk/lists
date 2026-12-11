import { CloudWatchLogsClient, FilterLogEventsCommand } from '@aws-sdk/client-cloudwatch-logs';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const region = 'us-east-2';
const TEN_MINUTES = 10 * 60 * 1000;

/**
 * What became of the function that tells people a list has changed: how often it ran lately, and
 * what kinds of error it had. Anyone can read what the nightly run prints, so no more is said.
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
  const errors = lines.filter((line) => /"errorType"|Task timed out/.test(line));
  const kinds = [...new Set(errors.map(kindOf))];
  const total = `The publisher ran ${String(runs)} times, with ${String(errors.length)} errors`;
  return [total, ...kinds].join('\n');
}

/** What may be printed: wording that is the same whoever and whatever it is about. */
const KNOWN = [
  /errorType[\\":]+[A-Za-z]{1,40}/g,
  /AppSync (answered \d{3}|refused|published nothing)/g,
  /Not Authorized to access (publishListChange|publishRemoval|listId|userId) on type \w+/g,
  /Validation error of type \w+/g,
  /Cannot return null for non-nullable type/g,
  /Unable to \w+/g,
  /fetch failed|is not a function|Cannot read properties|Cannot find module|Task timed out/g,
  /security token|signature we calculated|is not authorized to perform|AccessDenied/g,
];

/** The parts of an error that are in so many words in `KNOWN`, and nothing else from it. */
export const kindOf = (line: string): string =>
  KNOWN.flatMap((known) => line.match(known) ?? [])
    .map((words) => words.replace(/[\\":]+/, ' '))
    .join(', ') || 'Something else';
