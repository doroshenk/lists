import { UserError } from './errors';

/** What the app says about an error it did not expect: web/src/errors/report.ts. */
export interface ErrorReport {
  /** The kind of error, such as TypeError. */
  name: string;
  /** The screen, with ids left out, such as /lists/:id. */
  where: string;
  /** Where in the app's own code, without the address it was served from. */
  stack: string;
}

const NAME = /^[\w$.]{1,100}$/;
const MAX_WHERE = 200;
const MAX_STACK = 2000;

/**
 * Writes the report to the log, where an alarm counts the CLIENT_ERROR lines. Nothing in it says
 * who sent it, and anything longer or odder than the app sends is refused.
 */
export const reportError = (report: ErrorReport): true => {
  const { name, where, stack } = report;
  if (!NAME.test(name) || where.length > MAX_WHERE || stack.length > MAX_STACK)
    throw new UserError('REPORT_INVALID');
  console.log(`CLIENT_ERROR ${JSON.stringify({ name, where, stack })}`);
  return true;
};
