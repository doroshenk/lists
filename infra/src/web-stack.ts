import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import {
  AccessLevel,
  CachePolicy,
  Distribution,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  HttpVersion,
  PriceClass,
  ResponseHeadersPolicy,
  SecurityPolicyProtocol,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { BlockPublicAccess, Bucket, BucketEncryption, ObjectOwnership } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment';
import {
  AwsCustomResource,
  AwsCustomResourcePolicy,
  PhysicalResourceId,
} from 'aws-cdk-lib/custom-resources';
import type { Construct } from 'constructs';
import { join } from 'node:path';
import { API_HOST_PARAMETER, WEB_CONFIG_PARAMETER } from './api-stack';
import { authDomain } from './auth-stack';
import type { Stage } from './github-deploy-stack';
import { PHOTO_HOST_PARAMETER } from './photos-stack';

export const WEB_DOMAINS: Record<Stage, string> = {
  dev: 'dev.lists.doroshenk.com',
  prod: 'lists.doroshenk.com',
};

// Only the app's own files may run. Inline styles are allowed because the theme is a <style>
// element React renders.
const contentSecurityPolicy = (hosts: string[], photoHost: string) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://${photoHost}`,
    `connect-src 'self' ${hosts.join(' ')} https://${photoHost}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

/**
 * Runs in CloudFront on each request. A path whose last part has no dot (`/`, `/lists/abc`) is a
 * screen of the app, so it gets index.html and the app shows that screen. Anything with a dot is a
 * file, which is served as it is or comes back as a real 404.
 */
export const APP_ROUTE_FUNCTION = `function handler(event) {
  var request = event.request;
  var last = request.uri.split('/').pop();
  if (last.indexOf('.') === -1) request.uri = '/index.html';
  return request;
}`;

export interface WebStackProps extends StackProps {
  stage: Stage;
  /** The built web app, `web/dist`. */
  assetPath: string;
  /** Where this stage's auth and API stacks are; they must be deployed first. */
  authRegion: string;
}

/**
 * Hosts the web app: a private bucket that only this stage's CloudFront distribution can read,
 * served over HTTPS on the stage's hostname. It must be deployed in us-east-1, the only region
 * CloudFront takes certificates from. DNS is at Network Solutions, so the first deploy waits
 * until the certificate's validation CNAME is added there by hand.
 */
export class WebStack extends Stack {
  constructor(scope: Construct, id: string, props: WebStackProps) {
    super(scope, id, props);
    const domainName = WEB_DOMAINS[props.stage];
    const isProd = props.stage === 'prod';

    const bucket = new Bucket(this, 'SiteBucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      autoDeleteObjects: !isProd,
    });

    const certificate = new Certificate(this, 'Certificate', {
      domainName,
      validation: CertificateValidation.fromDns(),
    });

    // Which Cognito pool to sign in to and where the API is, from their region. These are not known
    // until deploy time, so the id changes on purpose to make every deploy read them again and
    // pick up a replaced pool. As a result cdk diff always shows these resources changing.
    const readParameter = (id: string, name: string): string => {
      const call = {
        service: 'SSM',
        action: 'getParameter',
        parameters: { Name: name },
        region: props.authRegion,
        physicalResourceId: PhysicalResourceId.of(Date.now().toString()),
      };
      return new AwsCustomResource(this, id, {
        onCreate: call,
        onUpdate: call,
        policy: AwsCustomResourcePolicy.fromSdkCalls({
          resources: [`arn:aws:ssm:${props.authRegion}:${this.account}:parameter${name}`],
        }),
        installLatestAwsSdk: false,
      }).getResponseField('Parameter.Value');
    };
    const config = readParameter('ReadWebConfig', WEB_CONFIG_PARAMETER);
    const photoHost = readParameter('ReadPhotoHost', PHOTO_HOST_PARAMETER);
    const apiHost = readParameter('ReadApiHost', API_HOST_PARAMETER);

    const headers = new ResponseHeadersPolicy(this, 'SecurityHeaders', {
      // Nothing the app does needs these, so nothing on the page may ask for them. Photos come
      // through the phone's own picker, which needs no permission here.
      customHeadersBehavior: {
        customHeaders: [
          {
            header: 'Permissions-Policy',
            value:
              'camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), serial=(), hid=(), display-capture=(), browsing-topics=()',
            override: true,
          },
        ],
      },
      securityHeadersBehavior: {
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(730),
          includeSubdomains: false,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        contentSecurityPolicy: {
          contentSecurityPolicy: contentSecurityPolicy(
            [
              `https://cognito-idp.${props.authRegion}.amazonaws.com`,
              `https://${authDomain(props.stage, props.authRegion)}`,
              `https://${apiHost}`,
              // Live updates, from the same host but for one part of its name.
              `wss://${Fn.join('appsync-realtime-api', Fn.split('appsync-api', apiHost))}`,
            ],
            photoHost,
          ),
          override: true,
        },
      },
    });

    const appRoute = new CloudFrontFunction(this, 'AppRoute', {
      code: FunctionCode.fromInline(APP_ROUTE_FUNCTION),
      runtime: FunctionRuntime.JS_2_0,
    });

    const distribution = new Distribution(this, 'Distribution', {
      defaultBehavior: {
        // List access lets S3 answer a missing file with 404 rather than 403.
        origin: S3BucketOrigin.withOriginAccessControl(bucket, {
          originAccessLevels: [AccessLevel.READ, AccessLevel.LIST],
        }),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: headers,
        compress: true,
        functionAssociations: [{ function: appRoute, eventType: FunctionEventType.VIEWER_REQUEST }],
      },
      domainNames: [domainName],
      certificate,
      minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultRootObject: 'index.html',
      httpVersion: HttpVersion.HTTP2_AND_3,
      priceClass: PriceClass.PRICE_CLASS_100,
    });

    // Vite puts its build files in assets/ with their content in their names, so they can be
    // cached for good. Old ones are kept, so a page still open on the last build can load them.
    const hashed = new BucketDeployment(this, 'HashedFiles', {
      sources: [Source.asset(join(props.assetPath, 'assets'))],
      destinationBucket: bucket,
      destinationKeyPrefix: 'assets/',
      prune: false,
      cacheControl: [
        CacheControl.setPublic(),
        CacheControl.maxAge(Duration.days(365)),
        CacheControl.immutable(),
      ],
    });
    // Everything else (index.html, and later the service worker and manifest) keeps its name
    // between builds, so it is never cached. It goes up after the files it points at.
    const named = new BucketDeployment(this, 'NamedFiles', {
      sources: [
        Source.asset(props.assetPath, { exclude: ['assets'] }),
        Source.data('config.json', config),
      ],
      destinationBucket: bucket,
      exclude: ['assets/*'],
      cacheControl: [CacheControl.noCache()],
      distribution,
      distributionPaths: ['/*'],
    });
    named.node.addDependency(hashed);

    new CfnOutput(this, 'DistributionDomainName', {
      value: distribution.distributionDomainName,
      description: `Point a CNAME for ${domainName} at this`,
    });
  }
}
