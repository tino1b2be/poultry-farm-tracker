import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import { Construct } from 'constructs';

export interface CloudFrontCertStackProps extends cdk.StackProps {
  frontendDomain: string;
  parentDomain: string;
}

/**
 * Dedicated stack for the CloudFront ACM certificate.
 * CloudFront requires certs to live in us-east-1, so this stack must be
 * deployed there regardless of the primary stack region. Consumers import
 * the cert via cross-region references (crossRegionReferences: true must
 * be set on both this stack and the consumer stack).
 */
export class CloudFrontCertStack extends cdk.Stack {
  /** ACM certificate usable by CloudFront (us-east-1) */
  public readonly certificate: acm.ICertificate;

  constructor(scope: Construct, id: string, props: CloudFrontCertStackProps) {
    super(scope, id, props);

    const hostedZone = route53.HostedZone.fromLookup(this, 'ParentHostedZone', {
      domainName: props.parentDomain,
    });

    this.certificate = new acm.Certificate(this, 'CloudFrontCert', {
      domainName: props.frontendDomain,
      validation: acm.CertificateValidation.fromDns(hostedZone),
    });
  }
}
