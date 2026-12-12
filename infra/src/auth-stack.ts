import { fileURLToPath } from 'node:url';
import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  SecretValue,
  Stack,
  type StackProps,
} from 'aws-cdk-lib';
import {
  AccountRecovery,
  FeaturePlan,
  type IUserPool,
  type IUserPoolClient,
  OAuthScope,
  ProviderAttribute,
  UserPool,
  UserPoolClientIdentityProvider,
  UserPoolEmail,
  UserPoolIdentityProviderGoogle,
} from 'aws-cdk-lib/aws-cognito';
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { AttributeType, BillingMode, Table, type ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Policy, PolicyStatement, Role } from 'aws-cdk-lib/aws-iam';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { FilterPattern, LogGroup, MetricFilter, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { ITopic } from 'aws-cdk-lib/aws-sns';
import type { Construct } from 'constructs';
import { EMAIL_DOMAINS, senderAddress } from './email-stack';
import { gitHubProviderArn, gitHubWorkflow, type Stage } from './github-deploy-stack';
import { APP_DOMAINS } from './domains';
import { LIMIT_REACHED_METRIC } from './api-alarms';

/** Google's redirect URIs name these domains, so they must not change. */
export const AUTH_DOMAIN_PREFIXES: Record<Stage, string> = {
  dev: 'doroshenk-lists-dev',
  prod: 'doroshenk-lists-prod',
};

/** Secrets Manager secret, set by hand, holding `{ "clientId": ..., "clientSecret": ... }`. */
export const GOOGLE_OAUTH_SECRET = 'lists/google-oauth';

/** The role for the nightly tests, in dev only. */
export const E2E_ROLE_NAME = 'lists-e2e';

export const authDomain = (stage: Stage, region: string): string =>
  `${AUTH_DOMAIN_PREFIXES[stage]}.auth.${region}.amazoncognito.com`;

const authEntry = (name: string): string =>
  fileURLToPath(new URL(`../../api/src/auth/${name}.ts`, import.meta.url));
const LOCK_FILE = fileURLToPath(new URL('../../pnpm-lock.yaml', import.meta.url));

export interface AuthStackProps extends StackProps {
  stage: Stage;
  /** The Monitoring stack's topic, which alarms email. */
  alerts: ITopic;
}

/**
 * Sign-in (docs/plan.md, "Accounts and sign-in"): Google, or an 8-digit code emailed through SES,
 * and no passwords. A session lasts 30 days and is renewed whenever the app refreshes it.
 */
export class AuthStack extends Stack {
  readonly userPool: IUserPool;
  readonly userPoolClient: IUserPoolClient;
  /** How many sign-ins each person started, and whether they use codes. */
  readonly signIns: ITable;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id, props);
    const { stage, alerts } = props;
    const isProd = stage === 'prod';

    // What each trigger may do to the pool, granted once the pool exists (below).
    const grants: { id: string; fn: NodejsFunction; actions: string[] }[] = [];
    const trigger = (id: string, entry: string, actions: string[], logGroup?: LogGroup) => {
      const fn = new NodejsFunction(this, id, {
        logGroup,
        entry: authEntry(entry),
        depsLockFilePath: LOCK_FILE,
        runtime: Runtime.NODEJS_22_X,
        architecture: Architecture.ARM_64,
        memorySize: 256,
        timeout: Duration.seconds(10),
        bundling: { minify: true, sourceMap: true },
      });
      if (actions.length > 0) grants.push({ id, fn, actions });
      return fn;
    };
    const preSignUp = trigger('PreSignUp', 'pre-signup', [
      'AdminCreateUser',
      'AdminDeleteUser',
      'AdminLinkProviderForUser',
      'AdminSetUserPassword',
      'ListUsers',
    ]);
    // How many sign-ins each person has started this hour, so codes can be limited; those rows go a
    // day later. Also whether each person uses codes at all, for the admin panel, kept a year.
    const signIns = new Table(this, 'SignIns', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // Its own, so an alarm can see when it cannot count: the limit is off until that is fixed.
    const preAuthenticationLogs = new LogGroup(this, 'PreAuthenticationLogs', {
      retention: RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const preAuthentication = trigger(
      'PreAuthentication',
      'pre-authentication',
      [],
      preAuthenticationLogs,
    );
    const namespace = `Lists/${stage}`;
    new MetricFilter(this, 'SignInsNotCountedFilter', {
      logGroup: preAuthenticationLogs,
      filterPattern: FilterPattern.literal('"Could not count a sign-in"'),
      metricNamespace: namespace,
      metricName: 'SignInsNotCounted',
      metricValue: '1',
    });
    // Counts towards the API's alarm for anyone reaching a limit (infra/src/api-alarms.ts).
    new MetricFilter(this, 'LimitReachedFilter', {
      logGroup: preAuthenticationLogs,
      filterPattern: FilterPattern.literal('"LIMIT_REACHED"'),
      metricNamespace: namespace,
      metricName: LIMIT_REACHED_METRIC,
      metricValue: '1',
    });
    new Alarm(this, 'Alarm-sign-ins-not-counted', {
      alarmName: `lists-${stage}-sign-ins-not-counted`,
      alarmDescription:
        'Sign-ins could not be counted, so the limit on emailed codes is off. The PreAuthentication log says why.',
      metric: new Metric({
        namespace,
        metricName: 'SignInsNotCounted',
        statistic: 'Sum',
        period: Duration.minutes(5),
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    }).addAlarmAction(new SnsAction(alerts));
    this.signIns = signIns;
    preAuthentication.addEnvironment('TABLE_NAME', signIns.tableName);
    signIns.grant(preAuthentication, 'dynamodb:UpdateItem');
    const postConfirmation = trigger('PostConfirmation', 'post-confirmation', [
      'AdminSetUserPassword',
    ]);

    const pool = new UserPool(this, 'Users', {
      userPoolName: `lists-${stage}-users`,
      featurePlan: FeaturePlan.ESSENTIALS,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      // A new address only takes over once its owner has verified it.
      keepOriginal: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      // Cognito always lists passwords as a sign-in option, but nobody is ever given one.
      signInPolicy: { allowedFirstAuthFactors: { password: true, emailOtp: true } },
      accountRecovery: AccountRecovery.NONE,
      email: UserPoolEmail.withSES({
        fromEmail: senderAddress(stage),
        fromName: 'Lists',
        sesRegion: this.region,
        sesVerifiedDomain: EMAIL_DOMAINS[stage],
      }),
      lambdaTriggers: { preSignUp, preAuthentication, postConfirmation },
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    // A policy of its own, not the function's: the function's would make the pool and its triggers
    // depend on each other, as the pool names the triggers and the policy names the pool.
    for (const { id, fn, actions } of grants)
      if (fn.role)
        new Policy(this, `${id}PoolAccess`, {
          statements: [
            new PolicyStatement({
              actions: actions.map((a) => `cognito-idp:${a}`),
              resources: [pool.userPoolArn],
            }),
          ],
        }).attachToRole(fn.role);

    this.userPool = pool;

    // Members may use the admin panel (api/src/graphql/admin.ts). People are put in it by hand,
    // in the console or CLI: no function here has the right to.
    pool.addGroup('Admins', {
      groupName: 'admins',
      description: 'May use the admin panel. Add people only by hand.',
    });

    const google = new UserPoolIdentityProviderGoogle(this, 'Google', {
      userPool: pool,
      clientId: SecretValue.secretsManager(GOOGLE_OAUTH_SECRET, {
        jsonField: 'clientId',
      }).unsafeUnwrap(),
      clientSecretValue: SecretValue.secretsManager(GOOGLE_OAUTH_SECRET, {
        jsonField: 'clientSecret',
      }),
      scopes: ['openid', 'email', 'profile'],
      attributeMapping: {
        email: ProviderAttribute.GOOGLE_EMAIL,
        fullname: ProviderAttribute.GOOGLE_NAME,
        custom: { email_verified: ProviderAttribute.other('email_verified') },
      },
    });

    const domain = pool.addDomain('Domain', {
      cognitoDomain: { domainPrefix: AUTH_DOMAIN_PREFIXES[stage] },
    });

    const appUrls = [`https://${APP_DOMAINS[stage]}/`];
    if (!isProd) appUrls.push('http://localhost:5173/');

    const client = pool.addClient('Web', {
      userPoolClientName: 'web',
      generateSecret: false,
      authFlows: { user: true },
      refreshTokenValidity: Duration.days(30),
      refreshTokenRotationGracePeriod: Duration.seconds(60),
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      enableTokenRevocation: true,
      preventUserExistenceErrors: true,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [OAuthScope.OPENID, OAuthScope.EMAIL, OAuthScope.PROFILE],
        callbackUrls: appUrls,
        logoutUrls: appUrls,
      },
      supportedIdentityProviders: [
        UserPoolClientIdentityProvider.COGNITO,
        UserPoolClientIdentityProvider.GOOGLE,
      ],
    });
    client.node.addDependency(google);

    this.userPoolClient = client;

    // The nightly tests sign in to dev as users of their own. Cognito cannot limit this to those
    // users, so it can reach any dev account; there is no such role in prod.
    if (!isProd) {
      const role = new Role(this, 'E2eRole', {
        roleName: E2E_ROLE_NAME,
        maxSessionDuration: Duration.hours(1),
        assumedBy: gitHubWorkflow(gitHubProviderArn(this.account), stage, 'nightly.yml'),
      });
      pool.grant(role, 'cognito-idp:AdminCreateUser', 'cognito-idp:AdminSetUserPassword');
    }

    new CfnOutput(this, 'UserPoolId', { value: pool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: client.userPoolClientId });
    new CfnOutput(this, 'AuthDomain', { value: domain.baseUrl() });
  }
}
