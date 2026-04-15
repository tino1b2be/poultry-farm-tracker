import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Construct } from 'constructs';

export interface AuthStackProps extends cdk.StackProps {
  frontendDomain: string;
  apiDomain: string;
  envName: string;
}

export class AuthStack extends cdk.Stack {
  /** The Cognito User Pool ID */
  public readonly userPoolId: string;
  /** The Cognito App Client ID */
  public readonly userPoolClientId: string;
  /** The Cognito User Pool ARN */
  public readonly userPoolArn: string;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id, props);

    const { frontendDomain, envName } = props;

    // Cognito User Pool — email-based signup, email verification required
    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: `poultry-farm-${envName}-user-pool`,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
      },
      passwordPolicy: {
        minLength: 8,
        requireUppercase: true,
        requireLowercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: envName === 'prod' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    // Environment-aware callback and logout URLs
    const callbackUrls =
      envName === 'prod'
        ? [`https://${frontendDomain}/auth/callback`]
        : [
            `https://${frontendDomain}/auth/callback`,
            'http://localhost:5173/auth/callback',
          ];

    const logoutUrls =
      envName === 'prod'
        ? [`https://${frontendDomain}/`]
        : [`https://${frontendDomain}/`, 'http://localhost:5173/'];

    // App Client — no secret (SPA client)
    const userPoolClient = userPool.addClient('AppClient', {
      userPoolClientName: `poultry-farm-${envName}-app-client`,
      generateSecret: false,
      authFlows: {
        userSrp: true,
        userPassword: true,
      },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls,
        logoutUrls,
      },
      preventUserExistenceErrors: true,
    });

    // Exports
    this.userPoolId = userPool.userPoolId;
    this.userPoolClientId = userPoolClient.userPoolClientId;
    this.userPoolArn = userPool.userPoolArn;

    // CloudFormation outputs
    new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClientId });
    new cdk.CfnOutput(this, 'UserPoolArn', { value: this.userPoolArn });
  }
}
