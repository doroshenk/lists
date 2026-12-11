import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { EMAIL_DOMAINS, EmailStack, senderAddress } from './email-stack';

const synth = (stage: 'dev' | 'prod') =>
  Template.fromStack(
    new EmailStack(new App(), `Lists-${stage}-Email`, {
      stage,
      env: { account: '111111111111', region: 'us-east-2' },
    }),
  );

describe('email domains', () => {
  it('sends from the hostname of each stage', () => {
    expect(EMAIL_DOMAINS).toEqual({ dev: 'dev.lists.doroshenk.com', prod: 'lists.doroshenk.com' });
    expect(senderAddress('prod')).toBe('no-reply@lists.doroshenk.com');
  });
});

describe.each(['dev', 'prod'] as const)('EmailStack (%s)', (stage) => {
  let built: Template;
  beforeAll(() => {
    built = synth(stage);
  }, 60_000);

  it('verifies the domain with DKIM, so codes are signed and land in the inbox', () => {
    built.hasResourceProperties('AWS::SES::EmailIdentity', {
      EmailIdentity: EMAIL_DOMAINS[stage],
      DkimSigningAttributes: { NextSigningKeyLength: 'RSA_2048_BIT' },
    });
  });

  it('reports the three DKIM records to add at Network Solutions', () => {
    for (const n of ['1', '2', '3']) {
      built.hasOutput(`DkimRecord${n}Name`, {});
      built.hasOutput(`DkimRecord${n}Value`, {});
    }
  });
});
