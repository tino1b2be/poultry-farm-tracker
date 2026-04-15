import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';

export interface FrontendStackProps extends cdk.StackProps {
  certificate: cdk.aws_certificatemanager.ICertificate;
  hostedZone: cdk.aws_route53.IHostedZone;
  frontendDomain: string;
}

export class FrontendStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: FrontendStackProps) {
    super(scope, id, props);
    // Implementation in task 2.7
  }
}
