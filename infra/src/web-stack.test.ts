import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { APP_ROUTE_FUNCTION, WEB_DOMAINS, WebStack } from './web-stack';

const fakeBuild = () => {
  const dir = mkdtempSync(join(tmpdir(), 'lists-web-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Lists</title>');
  writeFileSync(join(dir, 'sw.js'), '');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'index-abc123.js'), '');
  return dir;
};

const synth = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new WebStack(new App(), `Lists-${stage}-Web`, {
      stage,
      assetPath: fakeBuild(),
      authRegion: 'us-east-2',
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

  it('sends paths that are not files to the app, so links into the app work', () => {
    built.hasResourceProperties('AWS::CloudFront::Function', {
      FunctionConfig: Match.objectLike({ Runtime: 'cloudfront-js-2.0' }),
      FunctionCode: APP_ROUTE_FUNCTION,
    });
    built.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({
          FunctionAssociations: [Match.objectLike({ EventType: 'viewer-request' })],
        }),
      }),
    });
  });

  it('lets a missing file be a real 404, not the app with a 200', () => {
    const config = Object.values(built.findResources('AWS::CloudFront::Distribution'))[0] as {
      Properties: { DistributionConfig: Record<string, unknown> };
    };
    expect(config.Properties.DistributionConfig).not.toHaveProperty('CustomErrorResponses');

    // Without list access S3 answers a missing key with 403, so CloudFront may also list.
    built.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Action: ['s3:GetObject', 's3:ListBucket'],
            Principal: { Service: 'cloudfront.amazonaws.com' },
          }),
        ]),
      },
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

  it('caches only the hashed build files for a year, and keeps earlier builds', () => {
    // Pages still open on the last build go on loading their files after a deploy.
    built.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'public, max-age=31536000, immutable' },
      DestinationBucketKeyPrefix: 'assets/',
      Prune: false,
    });
  });

  it('never caches the other files (index.html, service worker), so deploys show up at once', () => {
    built.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'no-cache' },
      Exclude: ['assets/*'],
      DistributionPaths: ['/*'],
    });
  });

  it("publishes the sign-in settings, read from the auth stack's region on every deploy", () => {
    const [reader] = Object.values(built.findResources('Custom::AWS')) as {
      Properties: { Create: unknown; Update: unknown };
    }[];
    for (const call of [reader?.Properties.Create, reader?.Properties.Update]) {
      const text = JSON.stringify(call);
      expect(text).toContain('/lists/web-config');
      expect(text).toContain('us-east-2');
    }
    expect(JSON.stringify(built.findResources('AWS::IAM::Policy'))).toContain(
      ':ssm:us-east-2:111111111111:parameter/lists/web-config',
    );
    // Part of the never-cached files, so pruning those leaves it alone.
    built.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'no-cache' },
      SourceMarkers: [{}, Match.objectLike({})],
      SourceObjectKeys: [Match.anyValue(), Match.anyValue()],
    });
  });

  it('reads the sign-in settings again on every deploy', () => {
    const readerId = () => {
      const [reader] = Object.values(synth(stage).findResources('Custom::AWS')) as {
        Properties: { Update: unknown };
      }[];
      return JSON.stringify(reader?.Properties.Update);
    };
    vi.spyOn(Date, 'now').mockReturnValue(1);
    const first = readerId();
    vi.spyOn(Date, 'now').mockReturnValue(2);
    const second = readerId();
    vi.restoreAllMocks();

    expect(second).not.toBe(first);
  }, 60_000);

  it('lets the app talk to Cognito and the API, and to nothing else', () => {
    built.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        SecurityHeadersConfig: Match.objectLike({
          ContentSecurityPolicy: Match.objectLike({
            ContentSecurityPolicy: Match.stringLikeRegexp(
              `connect-src 'self' https://cognito-idp\\.us-east-2\\.amazonaws\\.com https://doroshenk-lists-${stage}\\.auth\\.us-east-2\\.amazoncognito\\.com https://\\*\\.appsync-api\\.us-east-2\\.amazonaws\\.com;`,
            ),
          }),
        }),
      }),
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

describe('APP_ROUTE_FUNCTION', () => {
  const route = (uri: string): string => {
    // The function source is what CloudFront runs; evaluate it here to check its behaviour.
    type Handler = (event: { request: { uri: string } }) => { uri: string };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const load = new Function(`${APP_ROUTE_FUNCTION}; return handler;`) as () => Handler;
    const handler = load();
    return handler({ request: { uri } }).uri;
  };

  it.each(['/', '/lists/abc-123', '/settings', '/invite/token/'])(
    'serves the app for %s',
    (uri) => {
      expect(route(uri)).toBe('/index.html');
    },
  );

  it.each(['/assets/index-abc123.js', '/sw.js', '/manifest.webmanifest', '/icons/icon-192.png'])(
    'leaves the file %s alone',
    (uri) => {
      expect(route(uri)).toBe(uri);
    },
  );
});
