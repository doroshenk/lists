import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import {
  DkimIdentity,
  EasyDkimSigningKeyLength,
  EmailIdentity,
  Identity,
} from 'aws-cdk-lib/aws-ses';
import type { Construct } from 'constructs';
import type { Stage } from './github-deploy-stack';

/** Sign-in codes come from the same hostname as the app. */
export const EMAIL_DOMAINS: Record<Stage, string> = {
  dev: 'dev.lists.doroshenk.com',
  prod: 'lists.doroshenk.com',
};

export const senderAddress = (stage: Stage): string => `no-reply@${EMAIL_DOMAINS[stage]}`;

export interface EmailStackProps extends StackProps {
  stage: Stage;
}

/**
 * The SES identity Cognito sends sign-in codes from. DNS is at Network Solutions, so the three
 * DKIM records this stack reports are added there by hand. SES verifies the domain once it sees
 * them; Cognito refuses to send from it before then. New accounts are in the SES sandbox, which
 * only delivers to verified addresses until production access is granted (LST-092).
 */
export class EmailStack extends Stack {
  readonly identity: EmailIdentity;

  constructor(scope: Construct, id: string, props: EmailStackProps) {
    super(scope, id, props);

    this.identity = new EmailIdentity(this, 'Domain', {
      identity: Identity.domain(EMAIL_DOMAINS[props.stage]),
      dkimIdentity: DkimIdentity.easyDkim(EasyDkimSigningKeyLength.RSA_2048_BIT),
    });

    const { identity } = this;
    const records = [
      ['1', identity.dkimDnsTokenName1, identity.dkimDnsTokenValue1],
      ['2', identity.dkimDnsTokenName2, identity.dkimDnsTokenValue2],
      ['3', identity.dkimDnsTokenName3, identity.dkimDnsTokenValue3],
    ] as const;
    for (const [n, name, value] of records) {
      new CfnOutput(this, `DkimRecord${n}Name`, { value: name });
      new CfnOutput(this, `DkimRecord${n}Value`, { value });
    }
  }
}
