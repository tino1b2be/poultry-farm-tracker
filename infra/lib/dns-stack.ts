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
  /** The ACM certificate (us-east-1) covering both frontend and API domains */
  public readonly certificate: acm.ICertificate;
  /** The Route 53 hosted zone for the parent domain */
  public readonly hostedZone: route53.IHostedZone;

  constructor(scope: Construct, id: string, props: DnsStackProps) {
    super(scope, id, props);

    // Look up the existing example.com hosted zone in Route 53
    this.hostedZone = route53.HostedZone.fromLookup(this, 'ParentHostedZone', {
      domainName: props.parentDomain,
    });

    // Provision a single ACM certificate with SAN covering both frontend and API subdomains.
    // DNS validation automatically creates the required CNAME records in the hosted zone.
    // This stack should be deployed in us-east-1 so the certificate is valid for CloudFront.
    this.certificate = new acm.Certificate(this, 'SiteCertificate', {
      domainName: props.frontendDomain,
      subjectAlternativeNames: [props.apiDomain],
      validation: acm.CertificateValidation.fromDns(this.hostedZone),
    });
  }
}
