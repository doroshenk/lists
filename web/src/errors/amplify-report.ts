import { graphql } from '../api/graphql';
import type { ErrorReport } from './report';

export const sendErrorReport = async ({ name, where, stack }: ErrorReport): Promise<void> => {
  await graphql(
    `
      mutation ReportError($name: String!, $where: String!, $stack: String!) {
        reportError(name: $name, where: $where, stack: $stack)
      }
    `,
    { name, where, stack },
  );
};
