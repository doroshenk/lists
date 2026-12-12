import { Duration, type Stack } from 'aws-cdk-lib';
import type { IGraphqlApi } from 'aws-cdk-lib/aws-appsync';
import {
  Alarm,
  ComparisonOperator,
  MathExpression,
  Metric,
  type IMetric,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import type { IFunction } from 'aws-cdk-lib/aws-lambda';
import { FilterPattern, type ILogGroup, MetricFilter } from 'aws-cdk-lib/aws-logs';
import type { ITopic } from 'aws-cdk-lib/aws-sns';
import type { IQueue } from 'aws-cdk-lib/aws-sqs';
import type { Stage } from './github-deploy-stack';

export interface ApiAlarmsProps {
  stage: Stage;
  /** Where alarms email John. */
  alerts: ITopic;
  api: IGraphqlApi;
  /** The resolver's log, where it writes what failed and what the app reported. */
  resolverLogs: ILogGroup;
  /** The functions that work in the background, where nobody sees them fail. */
  workers: IFunction[];
  /** Where work that kept failing ends up. */
  deadLetters: IQueue[];
}

/** What a refusal for reaching a limit counts towards, from any log. */
export const LIMIT_REACHED_METRIC = 'LimitReached';

const HOUR = Duration.hours(1);
const FIVE_MINUTES = Duration.minutes(5);

/**
 * The alarms behind the alert emails (docs/plan.md, "Monitoring"). Each one counts the same way,
 * so a quiet hour with nothing measured is never an alarm.
 *
 * Fewer than ten alarm metrics fit the free tier, so failures of a kind are added up into one.
 */
export const addApiAlarms = (stack: Stack, props: ApiAlarmsProps): void => {
  const { stage, alerts, api, resolverLogs, workers, deadLetters } = props;
  const namespace = `Lists/${stage}`;

  const alarm = (name: string, description: string, metric: IMetric, threshold: number) => {
    new Alarm(stack, `Alarm-${name}`, {
      alarmName: `lists-${stage}-${name}`,
      alarmDescription: description,
      metric,
      threshold,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    }).addAlarmAction(new SnsAction(alerts));
  };
  /** Counts the resolver's log lines that match. */
  const counted = (name: string, pattern: string, period: Duration) => {
    new MetricFilter(stack, `${name}Filter`, {
      logGroup: resolverLogs,
      filterPattern: FilterPattern.literal(pattern),
      metricNamespace: namespace,
      metricName: name,
      metricValue: '1',
    });
    return new Metric({ namespace, metricName: name, statistic: 'Sum', period });
  };
  // Math expressions name their metrics m0, m1 and so on.
  const sumOf = (metrics: IMetric[], period: Duration, label: string) =>
    new MathExpression({
      expression: metrics.map((_, i) => `m${String(i)}`).join(' + '),
      usingMetrics: Object.fromEntries(metrics.map((metric, i) => [`m${String(i)}`, metric])),
      period,
      label,
    });
  const appSync = (metricName: string, period: Duration) =>
    new Metric({
      namespace: 'AWS/AppSync',
      metricName,
      dimensionsMap: { GraphQLAPIId: api.apiId },
      statistic: 'Sum',
      period,
    });

  alarm('api-errors', 'The API answered with server errors.', appSync('5XXError', FIVE_MINUTES), 5);
  // Refusing someone (a UserError) is not a failure, and the resolver logs nothing for it. What it
  // could not do, it logs with console.error.
  alarm(
    'resolver-failures',
    'The resolver kept failing to answer. Its log says what failed.',
    // The app's reports (CLIENT_ERROR) are not the resolver's failures, whatever is in them.
    counted('ResolverFailures', '"ERROR" -"Invoke Error" -"CLIENT_ERROR"', FIVE_MINUTES),
    3,
  );
  alarm(
    'function-errors',
    'A function working in the background failed: live updates, photo clean-up or notifications.',
    sumOf(
      workers.map((worker) => worker.metricErrors({ period: FIVE_MINUTES, statistic: 'Sum' })),
      FIVE_MINUTES,
      'Errors',
    ),
    1,
  );
  alarm(
    'cleanup-failures',
    'Photos were not deleted, or notifications not sent, even after retrying. See the queues.',
    sumOf(
      deadLetters.map((queue) =>
        queue.metricApproximateNumberOfMessagesVisible({
          period: FIVE_MINUTES,
          statistic: 'Maximum',
        }),
      ),
      FIVE_MINUTES,
      'Waiting',
    ),
    1,
  );
  // A family makes a few hundred requests in a busy hour.
  alarm('traffic', 'Far more requests than a family makes.', appSync('Requests', HOUR), 5000);
  // Each emailed sign-in code is one SES send, and the app sends nothing else.
  alarm(
    'sign-in-codes',
    'Unusually many sign-in codes were emailed.',
    new Metric({ namespace: 'AWS/SES', metricName: 'Send', statistic: 'Sum', period: HOUR }),
    30,
  );
  // Both the resolver and the sign-in trigger (infra/src/auth-stack.ts) count into this metric.
  // The alarm emails when it goes off, not at each refusal, so nobody can flood the inbox with it.
  alarm(
    'limit-reached',
    'Someone was refused for reaching a limit. The resolver and PreAuthentication logs have LIMIT_REACHED lines saying who; the admin panel flags them.',
    counted(LIMIT_REACHED_METRIC, '"LIMIT_REACHED"', HOUR),
    1,
  );
  alarm(
    'app-errors',
    "The app kept failing on people's phones. The resolver's log has the CLIENT_ERROR lines.",
    counted('AppErrors', '"CLIENT_ERROR"', HOUR),
    10,
  );
};
