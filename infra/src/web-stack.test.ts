import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { WEB_DOMAINS, WebStack } from './web-stack';

const fakeBuild = () => {
  const dir = mkdtempSync(join(tmpdir(), 'lists-web-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Lists</title>');
  return dir;
};

const synth = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new WebStack(new App(), `Lists-${stage}-Web`, {
      stage,
      assetPath: fakeBuild(),
      env: { account: '111111111111', region: 'us-east-1' },
    }),
  );

interface Statement {
  Effect: string;
  Principal?: unknown;
  Condition?: unknown;
}

describe('WEB_DOMAINS', () => {
  it('serves dev and prod from their own hostnames', () => {
    expect(WEB_DOMAINS).toEqual({ dev: 'dev.lists.doroshenk.com', prod: 'lists.doroshenk.com' });
  });
});

describe.each(['dev', 'prod'] as const)('WebStack (%s)', (stage) => {
  let built: Template;
  // The first synth loads aws-cdk-lib and bundles the deployment assets.
  beforeAll(() => {
    built = synth(stage);
  }, 60_000);

  it('never makes the site bucket public', () => {
    built.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
    });

    const policies = built.findResources('AWS::S3::BucketPolicy');
    const statements = Object.values(policies).flatMap(
      (p) =>
        (p as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
          .PolicyDocument.Statement,
    );
    // The only things allowed in are this stage's CloudFront distribution and, in dev, the
    // cleanup function CDK adds to empty the bucket when the stack is deleted.
    for (const statement of statements.filter((s) => s.Effect === 'Allow')) {
      expect(statement.Principal).not.toBe('*');
      expect(statement.Principal).not.toEqual({ AWS: '*' });
    }
    expect(statements).toContainEqual(
      expect.objectContaining({
        Effect: 'Allow',
        Principal: { Service: 'cloudfront.amazonaws.com' },
        Condition: { StringEquals: { 'AWS:SourceArn': expect.anything() as unknown } },
      }),
    );
  });

  it('refuses requests to the bucket that are not over HTTPS', () => {
    built.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });
  });

  it('gets a certificate for its hostname, validated by DNS', () => {
    built.hasResourceProperties('AWS::CertificateManager::Certificate', {
      DomainName: WEB_DOMAINS[stage],
      ValidationMethod: 'DNS',
    });
  });

  it('reaches the bucket only through CloudFront origin access control', () => {
    built.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    built.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Origins: [Match.objectLike({ OriginAccessControlId: Match.anyValue() })],
      }),
    });
  });

  it('serves the app over HTTPS only, on its hostname', () => {
    built.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Aliases: [WEB_DOMAINS[stage]],
        DefaultRootObject: 'index.html',
        ViewerCertificate: Match.objectLike({
          MinimumProtocolVersion: 'TLSv1.2_2021',
          SslSupportMethod: 'sni-only',
        }),
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
      }),
    });
  });

  it('answers any unknown path with the app, so links into the app work', () => {
    built.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CustomErrorResponses: [
          {
            ErrorCode: 403,
            ResponseCode: 200,
            ResponsePagePath: '/index.html',
            ErrorCachingMinTTL: 0,
          },
          {
            ErrorCode: 404,
            ResponseCode: 200,
            ResponsePagePath: '/index.html',
            ErrorCachingMinTTL: 0,
          },
        ],
      }),
    });
  });

  it('sends security headers with every response', () => {
    built.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        SecurityHeadersConfig: Match.objectLike({
          StrictTransportSecurity: Match.objectLike({ AccessControlMaxAgeSec: 63072000 }),
          ContentTypeOptions: Match.objectLike({ Override: true }),
          FrameOptions: Match.objectLike({ FrameOption: 'DENY' }),
          ReferrerPolicy: Match.objectLike({ ReferrerPolicy: 'strict-origin-when-cross-origin' }),
          ContentSecurityPolicy: Match.objectLike({
            ContentSecurityPolicy: Match.stringLikeRegexp("script-src 'self';"),
          }),
        }),
      }),
    });
  });

  it('loads no scripts from anywhere but the site itself', () => {
    const policy = Object.values(
      built.findResources('AWS::CloudFront::ResponseHeadersPolicy'),
    )[0] as {
      Properties: {
        ResponseHeadersPolicyConfig: {
          SecurityHeadersConfig: { ContentSecurityPolicy: { ContentSecurityPolicy: string } };
        };
      };
    };
    const csp =
      policy.Properties.ResponseHeadersPolicyConfig.SecurityHeadersConfig.ContentSecurityPolicy
        .ContentSecurityPolicy;

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
  });

  it('never caches index.html, so a new deploy shows up straight away', () => {
    built.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'no-cache' },
      Prune: false,
      DistributionPaths: ['/index.html'],
    });
  });

  it('caches the hashed build files for a year', () => {
    built.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'public, max-age=31536000, immutable' },
      Exclude: ['index.html'],
    });
  });

  it('reports the CloudFront hostname, for the DNS record that points at it', () => {
    built.hasOutput('DistributionDomainName', { Value: Match.anyValue() });
  });
});

describe('WebStack bucket lifetime', () => {
  it('keeps the prod bucket if the stack is deleted', () => {
    synth('prod').hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain' });
  }, 60_000);

  it('empties and deletes the dev bucket with its stack', () => {
    const dev = synth('dev');

    dev.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Delete' });
    dev.resourceCountIs('Custom::S3AutoDeleteObjects', 1);
  }, 60_000);
});
