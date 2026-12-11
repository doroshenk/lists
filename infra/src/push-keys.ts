import { fileURLToPath } from 'node:url';
import { CustomResource, Duration, RemovalPolicy } from 'aws-cdk-lib';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Secret, type ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Provider } from 'aws-cdk-lib/custom-resources';
import { Construct } from 'constructs';

const repoPath = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/** The pair of keys push notifications are signed with, made by the first deploy. */
export class PushKeys extends Construct {
  /** Holds both, as `{ "publicKey": ..., "privateKey": ... }`. */
  readonly secret: ISecret;
  /** What a phone needs to recognise them. */
  readonly publicKey: string;

  constructor(scope: Construct, id: string, { isProd }: { isProd: boolean }) {
    super(scope, id);

    this.secret = new Secret(this, 'Secret', {
      description: 'The keys push notifications are signed with',
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
    const maker = new NodejsFunction(this, 'Maker', {
      entry: repoPath('api/src/push/make-keys-handler.ts'),
      depsLockFilePath: repoPath('pnpm-lock.yaml'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      timeout: Duration.seconds(30),
      bundling: { minify: true, sourceMap: true },
      environment: { SECRET_ID: this.secret.secretArn },
    });
    this.secret.grantRead(maker);
    this.secret.grantWrite(maker);
    const made = new CustomResource(this, 'Keys', {
      serviceToken: new Provider(this, 'Provider', { onEventHandler: maker }).serviceToken,
    });
    this.publicKey = made.getAttString('publicKey');
  }
}
