import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import { Construct } from 'constructs';

export interface DnsStackProps extends cdk.StackProps {
  frontendDomain: string;
  apiDomain: string;
  parentDomain: string;
}

export class DnsStack extends cdk.Stack {
  /** ACM certificate for CloudFront (must be us-east-1) */
  public readonly cloudfrontCertificate: acm.ICertificate;
  /** ACM certificate for API Gateway (regional, same region as stack) */
  public readonly apiCertificate: acm.ICertificate;
  /** The Route 53 hosted zone for the parent domain */
  public readonly hostedZone: route53.IHostedZone;

  constructor(scope: Construct, id: string, props: DnsStackProps) {
    super(scope, id, props);

    this.hostedZone = route53.HostedZone.fromLookup(this, 'ParentHostedZone', {
      domainName: props.parentDomain,
    });

    // Import existing us-east-1 wildcard cert for CloudFront
    const usEast1CertArn = this.node.tryGetContext('cloudfrontCertArn');
    if (usEast1CertArn) {
      this.cloudfrontCertificate = acm.Certificate.fromCertificateArn(
        this, 'CloudFrontCert', usEast1CertArn,
      );
    } else {
      // Fallback: create a cross-region cert (requires DnsValidatedCertificate)
      this.cloudfrontCertificate = new acm.Certificate(this, 'CloudFrontCert', {
        domainName: props.frontendDomain,
        validation: acm.CertificateValidation.fromDns(this.hostedZone),
      });
    }

    // Create a regional cert for API Gateway custom domain (same region as stack)
    this.apiCertificate = new acm.Certificate(this, 'ApiRegionalCert', {
      domainName: props.apiDomain,
      validation: acm.CertificateValidation.fromDns(this.hostedZone),
    });
  }
}
