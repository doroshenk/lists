import { Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import type { Stage } from './github-deploy-stack';

/** The SSM parameter, in each account, holding the address alerts go to. Set it by hand. */
export const ALERT_EMAIL_PARAMETER = '/lists/alert-email';

export interface MonitoringStackProps extends StackProps {
  stage: Stage;
}

/**
 * Where alerts go: one SNS topic per stage that emails John. The repo is public, so the address
 * comes from SSM when the stack deploys. Alarms in later tickets publish to `alerts`.
 */
export class MonitoringStack extends Stack {
  readonly alerts: Topic;

  constructor(scope: Construct, id: string, props: MonitoringStackProps) {
    super(scope, id, props);

    this.alerts = new Topic(this, 'Alerts', {
      topicName: `lists-${props.stage}-alerts`,
      displayName: `Lists ${props.stage} alerts`,
      enforceSSL: true,
    });
    this.alerts.addSubscription(
      new EmailSubscription(StringParameter.valueForStringParameter(this, ALERT_EMAIL_PARAMETER)),
    );

    // Never fires by itself: nothing writes this metric. To check alerts arrive, run
    // aws cloudwatch set-alarm-state --alarm-name lists-<stage>-alert-test --state-value ALARM
    //   --state-reason test
    const test = new Alarm(this, 'AlertTest', {
      alarmName: `lists-${props.stage}-alert-test`,
      alarmDescription: 'Set by hand to check that alert emails arrive. Safe to ignore.',
      metric: new Metric({
        namespace: 'Lists',
        metricName: 'AlertTest',
        period: Duration.days(1),
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });
    test.addAlarmAction(new SnsAction(this.alerts));
  }
}
