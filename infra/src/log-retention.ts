import { CfnResource, type IAspect, Stack } from 'aws-cdk-lib';
import { CfnFunction } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { IConstruct } from 'constructs';

const FUNCTION_TYPE = 'AWS::Lambda::Function';

/**
 * Logs are kept 14 days (docs/plan.md). Without a log group of its own, a Lambda function writes
 * to one Lambda creates on first run, which keeps logs forever. This gives every function in the
 * app that has no log group, including the ones CDK adds for custom resources, a log group kept
 * for 14 days.
 */
export class DefaultLogRetention implements IAspect {
  visit(node: IConstruct): void {
    if (!CfnResource.isCfnResource(node) || node.cfnResourceType !== FUNCTION_TYPE) return;
    if (hasLogGroup(node)) return;

    const logGroup = new LogGroup(Stack.of(node), `${node.node.path.replace(/\//g, '-')}Logs`, {
      retention: RetentionDays.TWO_WEEKS,
    });
    node.addPropertyOverride('LoggingConfig.LogGroup', logGroup.logGroupName);
  }
}

// CDK's own helper functions are plain CloudFormation resources and never set a log group.
const hasLogGroup = (node: CfnResource): boolean =>
  node instanceof CfnFunction &&
  node.loggingConfig !== undefined &&
  'logGroup' in node.loggingConfig &&
  node.loggingConfig.logGroup !== undefined;
