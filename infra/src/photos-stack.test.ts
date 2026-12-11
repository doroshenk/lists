import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { PHOTO_HOST_PARAMETER, PHOTO_PREFIXES, PhotosStack } from './photos-stack';

interface Statement {
  Effect: string;
  Principal?: unknown;
}

const stringLike = (pattern: RegExp) => expect.stringMatching(pattern) as unknown;

describe.each(['dev', 'prod'] as const)('PhotosStack (%s)', (stage) => {
  let built: Template;
  beforeAll(() => {
    const env = { account: '111111111111', region: 'us-east-2' };
    built = Template.fromStack(new PhotosStack(new App(), `Lists-${stage}-Photos`, { stage, env }));
  });

  it('keeps photos in one bucket that can never be public', () => {
    built.resourceCountIs('AWS::S3::Bucket', 1);
    built.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
      WebsiteConfiguration: Match.absent(),
      AccessControl: Match.absent(),
    });

    const statements = Object.values(built.findResources('AWS::S3::BucketPolicy')).flatMap(
      (policy) =>
        (policy as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
          .PolicyDocument.Statement,
    );
    // Only what empties dev's bucket when its stack is deleted is let in, and nothing in prod.
    const letIn = statements.filter(({ Effect }) => Effect !== 'Deny');
    expect(letIn.map(({ Principal }) => Principal)).toEqual(
      stage === 'prod'
        ? []
        : [{ AWS: { 'Fn::GetAtt': [stringLike(/^CustomS3AutoDelete/), 'Arn'] } }],
    );
  });

  it('encrypts them, and takes only encrypted connections', () => {
    built.hasResourceProperties('AWS::S3::Bucket', {
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [
          { ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } },
        ],
      },
    });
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

  it('takes uploads only from the app', () => {
    const domain = stage === 'prod' ? 'lists.doroshenk.com' : 'dev.lists.doroshenk.com';
    built.hasResourceProperties('AWS::S3::Bucket', {
      CorsConfiguration: {
        CorsRules: [
          { AllowedMethods: ['POST'], AllowedOrigins: [`https://${domain}`], MaxAge: 3600 },
        ],
      },
    });
  });

  it('deletes uploads nobody put on an item after 3 days', () => {
    built.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: {
        Rules: [{ Prefix: PHOTO_PREFIXES.uploads, ExpirationInDays: 3, Status: 'Enabled' }],
      },
    });
    expect(PHOTO_PREFIXES.photos.startsWith(PHOTO_PREFIXES.uploads)).toBe(false);
  });

  it('says where the bucket is, for the content security policy', () => {
    built.hasResourceProperties('AWS::SSM::Parameter', {
      Name: PHOTO_HOST_PARAMETER,
      Value: { 'Fn::GetAtt': [Match.stringLikeRegexp('^Bucket'), 'RegionalDomainName'] },
    });
  });

  it('keeps the photos in prod if the stack is deleted', () => {
    built.hasResource('AWS::S3::Bucket', {
      DeletionPolicy: stage === 'prod' ? 'Retain' : 'Delete',
    });
    built.resourceCountIs('Custom::S3AutoDeleteObjects', stage === 'prod' ? 0 : 1);
  });
});
