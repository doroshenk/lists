import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUTH_DOMAIN_PREFIXES, AuthStack, GOOGLE_OAUTH_SECRET } from './auth-stack';
import { MonitoringStack } from './monitoring-stack';

const synth = (stage: 'dev' | 'prod') => {
  const app = new App();
  const env = { account: '111111111111', region: 'us-east-2' };
  const { alerts } = new MonitoringStack(app, `Lists-${stage}-Monitoring`, { stage, env });
  return Template.fromStack(new AuthStack(app, `Lists-${stage}-Auth`, { stage, env, alerts }));
};

const origin = { dev: 'https://dev.lists.doroshenk.com/', prod: 'https://lists.doroshenk.com/' };

describe('auth names', () => {
  it('uses the Cognito domains Google redirects to', () => {
    expect(AUTH_DOMAIN_PREFIXES).toEqual({
      dev: 'doroshenk-lists-dev',
      prod: 'doroshenk-lists-prod',
    });
    expect(GOOGLE_OAUTH_SECRET).toBe('lists/google-oauth');
  });
});

const E2E_ROLE = { RoleName: 'lists-e2e' };

describe('the role for the nightly tests', () => {
  it('is for nightly.yml on main, in the dev environment, and nothing else', () => {
    synth('dev').hasResourceProperties('AWS::IAM::Role', {
      ...E2E_ROLE,
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub':
                  'repo:doroshenk@26264461/lists@1489068432:environment:dev:job_workflow_ref:doroshenk/lists/.github/workflows/nightly.yml@refs/heads/main',
              },
            },
          }),
        ],
      },
    });
  }, 120_000);

  it('can only set up test users, in this pool', () => {
    synth('dev').hasResourceProperties('AWS::IAM::Policy', {
      PolicyName: Match.stringLikeRegexp('^E2eRole'),
      PolicyDocument: {
        Statement: [
          {
            Effect: 'Allow',
            Action: ['cognito-idp:AdminCreateUser', 'cognito-idp:AdminSetUserPassword'],
            Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('^Users'), 'Arn'] },
          },
        ],
      },
    });
  }, 120_000);

  it('does not exist in prod', () => {
    expect(synth('prod').findResources('AWS::IAM::Role', { Properties: E2E_ROLE })).toEqual({});
  }, 120_000);
});

describe.each(['dev', 'prod'] as const)('AuthStack (%s)', (stage) => {
  let built: Template;
  beforeAll(() => {
    built = synth(stage);
  }, 120_000);

  it('signs people in with an emailed code, or Google, with their email as the user name', () => {
    built.hasResourceProperties('AWS::Cognito::UserPool', {
      UserPoolTier: 'ESSENTIALS',
      UsernameAttributes: ['email'],
      UsernameConfiguration: { CaseSensitive: false },
      AutoVerifiedAttributes: ['email'],
      Policies: Match.objectLike({
        SignInPolicy: { AllowedFirstAuthFactors: Match.arrayWith(['EMAIL_OTP']) },
      }),
    });
  });

  it('keeps the old email address until a new one is verified', () => {
    built.hasResourceProperties('AWS::Cognito::UserPool', {
      UserAttributeUpdateSettings: { AttributesRequireVerificationBeforeUpdate: ['email'] },
    });
  });

  it('sends codes through SES from the stage domain', () => {
    built.hasResourceProperties('AWS::Cognito::UserPool', {
      EmailConfiguration: Match.objectLike({
        EmailSendingAccount: 'DEVELOPER',
        From: Match.stringLikeRegexp(
          `no-reply@${stage === 'dev' ? 'dev.lists' : 'lists'}\\.doroshenk\\.com`,
        ),
      }),
    });
  });

  it('runs the pre-signup, pre-authentication and post-confirmation Lambdas', () => {
    built.hasResourceProperties('AWS::Cognito::UserPool', {
      LambdaConfig: {
        PreSignUp: Match.anyValue(),
        PreAuthentication: Match.anyValue(),
        PostConfirmation: Match.anyValue(),
      },
    });
  });

  it('counts sign-ins in a table of their own, which forgets them', () => {
    built.hasResourceProperties('AWS::DynamoDB::Table', {
      BillingMode: 'PAY_PER_REQUEST',
      TimeToLiveSpecification: { AttributeName: 'expiresAt', Enabled: true },
    });
    built.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 'dynamodb:UpdateItem', Effect: 'Allow' }),
        ]),
      },
    });
  });

  it.each([
    [
      'pre-signup',
      [
        'cognito-idp:AdminCreateUser',
        'cognito-idp:AdminDeleteUser',
        'cognito-idp:AdminLinkProviderForUser',
        'cognito-idp:AdminSetUserPassword',
        'cognito-idp:ListUsers',
      ],
    ],
    ['post-confirmation', 'cognito-idp:AdminSetUserPassword'],
  ])('lets the %s Lambda make only its own calls, on this pool alone', (_name, actions) => {
    built.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          {
            Effect: 'Allow',
            Action: actions,
            Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('^Users'), 'Arn'] },
          },
        ]),
      },
    });
  });

  it('has an admins group, which nothing in the stack can put anyone in', () => {
    built.resourceCountIs('AWS::Cognito::UserPoolGroup', 1);
    built.hasResourceProperties('AWS::Cognito::UserPoolGroup', {
      GroupName: 'admins',
      UserPoolId: { Ref: Match.stringLikeRegexp('^Users') },
    });
    built.resourceCountIs('AWS::Cognito::UserPoolUserToGroupAttachment', 0);
    expect(JSON.stringify(built.toJSON())).not.toMatch(
      /cognito-idp:(\*|Admin\*|AdminAddUserToGroup|CreateGroup|UpdateGroup)"/,
    );
  });

  it('gives no Lambda a say over other user pools in the account', () => {
    expect(JSON.stringify(built.toJSON())).not.toContain('userpool/*');
  });

  it('offers Google sign-in with the client kept in Secrets Manager', () => {
    built.hasResourceProperties('AWS::Cognito::UserPoolIdentityProvider', {
      ProviderName: 'Google',
      ProviderType: 'Google',
      ProviderDetails: Match.objectLike({
        authorize_scopes: 'openid email profile',
        client_id: Match.stringLikeRegexp('resolve:secretsmanager:lists/google-oauth'),
        client_secret: Match.stringLikeRegexp('resolve:secretsmanager:lists/google-oauth'),
      }),
      AttributeMapping: Match.objectLike({ email: 'email', email_verified: 'email_verified' }),
    });
  });

  it('hosts the Google redirect on its Cognito domain', () => {
    built.hasResourceProperties('AWS::Cognito::UserPoolDomain', {
      Domain: AUTH_DOMAIN_PREFIXES[stage],
    });
  });

  it('keeps people signed in for 30 days, renewed each time the app refreshes its session', () => {
    built.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      GenerateSecret: false,
      RefreshTokenValidity: 43200,
      TokenValidityUnits: Match.objectLike({ RefreshToken: 'minutes' }),
      RefreshTokenRotation: Match.objectLike({ Feature: 'ENABLED' }),
      EnableTokenRevocation: true,
      PreventUserExistenceErrors: 'ENABLED',
      // With rotation on, refreshing goes through GetTokensFromRefreshToken, so the older
      // ALLOW_REFRESH_TOKEN_AUTH flow is left out.
      ExplicitAuthFlows: ['ALLOW_USER_AUTH'],
    });
  });

  it('returns from Google only to the app itself', () => {
    const callbacks = stage === 'dev' ? [origin.dev, 'http://localhost:5173/'] : [origin.prod];
    built.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      AllowedOAuthFlows: ['code'],
      AllowedOAuthScopes: ['openid', 'email', 'profile'],
      CallbackURLs: callbacks,
      LogoutURLs: callbacks,
      SupportedIdentityProviders: ['COGNITO', 'Google'],
    });
  });

  it(`${stage === 'prod' ? 'protects' : 'does not protect'} the user pool from deletion`, () => {
    built.hasResource('AWS::Cognito::UserPool', {
      DeletionPolicy: stage === 'prod' ? 'Retain' : 'Delete',
      Properties: Match.objectLike({
        DeletionProtection: stage === 'prod' ? 'ACTIVE' : 'INACTIVE',
      }),
    });
  });

  it('reports what the web app needs to sign in', () => {
    for (const name of ['UserPoolId', 'UserPoolClientId', 'AuthDomain']) built.hasOutput(name, {});
  });
});

describe('the limit on sign-in codes', () => {
  it('counts each refusal for too many codes towards the alarm for limits', () => {
    synth('dev').hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '"LIMIT_REACHED"',
      MetricTransformations: [
        Match.objectLike({ MetricNamespace: 'Lists/dev', MetricName: 'LimitReached' }),
      ],
    });
  }, 120_000);

  it('emails the alert topic if sign-ins cannot be counted, as the limit is then off', () => {
    const built = synth('dev');

    built.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '"Could not count a sign-in"',
      MetricTransformations: [Match.objectLike({ MetricName: 'SignInsNotCounted' })],
    });
    const alarms = built.findResources('AWS::CloudWatch::Alarm', {
      Properties: { AlarmName: 'lists-dev-sign-ins-not-counted' },
    });
    const properties = Object.values(alarms)[0]?.Properties as Record<string, unknown> | undefined;
    expect(properties).toMatchObject({
      MetricName: 'SignInsNotCounted',
      Threshold: 1,
      TreatMissingData: 'notBreaching',
    });
    expect(JSON.stringify(properties?.AlarmActions)).toContain('Alerts');
  }, 120_000);
});
