import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import { Construct } from 'constructs';

export interface DnsStackProps extends cdk.StackProps {
  frontendDomain: string;
  apiDomain: string;
  parentDomain: string;
}

/**
 * Regional DNS stack — deployed in the primary region (eu-west-1).
 * Provides the Route 53 hosted zone lookup and the regional ACM cert for API Gateway.
 * The CloudFront certificate lives in a separate us-east-1 stack (CloudFrontCertStack).
 */
export class DnsStack extends cdk.Stack {
  /** ACM certificate for API Gateway (regional, same region as stack) */
  public readonly apiCertificate: acm.ICertificate;
  /** The Route 53 hosted zone for the parent domain */
  public readonly hostedZone: route53.IHostedZone;

  constructor(scope: Construct, id: string, props: DnsStackProps) {
    super(scope, id, props);

    this.hostedZone = route53.HostedZone.fromLookup(this, 'ParentHostedZone', {
      domainName: props.parentDomain,
    });

    // Regional cert for API Gateway custom domain (same region as stack).
    this.apiCertificate = new acm.Certificate(this, 'ApiRegionalCert', {
      domainName: props.apiDomain,
      validation: acm.CertificateValidation.fromDns(this.hostedZone),
    });
  }
}
