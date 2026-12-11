import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AUTH_DOMAIN_PREFIXES,
  AuthStack,
  GOOGLE_OAUTH_SECRET,
  WEB_CONFIG_PARAMETER,
  authDomain,
} from './auth-stack';

const synth = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new AuthStack(new App(), `Lists-${stage}-Auth`, {
      stage,
      env: { account: '111111111111', region: 'us-east-2' },
    }),
  );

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

  it('writes down the settings the web app needs, for the web stack to publish', () => {
    built.hasResourceProperties('AWS::SSM::Parameter', {
      Name: WEB_CONFIG_PARAMETER,
      Type: 'String',
      Value: Match.objectLike({
        'Fn::Join': [
          '',
          [
            '{"userPoolId":"',
            { Ref: Match.stringLikeRegexp('^Users') },
            '","userPoolClientId":"',
            { Ref: Match.stringLikeRegexp('^UsersWeb') },
            `","authDomain":"${authDomain(stage, 'us-east-2')}"}`,
          ],
        ],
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

  it('runs the pre-signup and post-confirmation Lambdas', () => {
    built.hasResourceProperties('AWS::Cognito::UserPool', {
      LambdaConfig: { PreSignUp: Match.anyValue(), PostConfirmation: Match.anyValue() },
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
  ])('lets the %s Lambda make only its own calls, on this account', (_name, actions) => {
    built.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          {
            Effect: 'Allow',
            Action: actions,
            Resource: 'arn:aws:cognito-idp:us-east-2:111111111111:userpool/*',
          },
        ]),
      },
    });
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
