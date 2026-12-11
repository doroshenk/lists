import { Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import {
  BlockPublicAccess,
  Bucket,
  BucketEncryption,
  HttpMethods,
  type IBucket,
  ObjectOwnership,
} from 'aws-cdk-lib/aws-s3';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import { APP_DOMAINS } from './domains';
import type { Stage } from './github-deploy-stack';

/**
 * How the names in the bucket start. A photo is uploaded under one and moved to the other when it
 * is put on an item, so whatever is left among the uploads is on nothing.
 */
export const PHOTO_PREFIXES = { uploads: 'uploads/', photos: 'photos/' } as const;

/** SSM parameter holding the bucket's host, for the web app's content security policy. */
export const PHOTO_HOST_PARAMETER = '/lists/photo-host';

export interface PhotosStackProps extends StackProps {
  stage: Stage;
}

/** The private bucket photos are kept in. People reach them only through signed links. */
export class PhotosStack extends Stack {
  readonly bucket: IBucket;

  constructor(scope: Construct, id: string, props: PhotosStackProps) {
    super(scope, id, props);

    const isProd = props.stage === 'prod';

    const bucket = new Bucket(this, 'Bucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      cors: [
        {
          allowedMethods: [HttpMethods.POST],
          allowedOrigins: [`https://${APP_DOMAINS[props.stage]}`],
          maxAge: Duration.hours(1).toSeconds(),
        },
      ],
      lifecycleRules: [{ prefix: PHOTO_PREFIXES.uploads, expiration: Duration.days(3) }],
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      // A bucket with anything in it cannot be deleted.
      autoDeleteObjects: !isProd,
    });
    this.bucket = bucket;

    new StringParameter(this, 'PhotoHost', {
      parameterName: PHOTO_HOST_PARAMETER,
      stringValue: bucket.bucketRegionalDomainName,
    });
  }
}
