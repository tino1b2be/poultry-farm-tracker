#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DnsStack } from '../lib/dns-stack';
import { CloudFrontCertStack } from '../lib/cloudfront-cert-stack';
import { DatabaseStack } from '../lib/database-stack';
import { AuthStack } from '../lib/auth-stack';
import { ApiStack } from '../lib/api-stack';
import { FrontendStack } from '../lib/frontend-stack';

const app = new cdk.App();
const envName = app.node.tryGetContext('env') || 'dev';

const account = process.env.CDK_DEFAULT_ACCOUNT || 'YOUR_AWS_ACCOUNT_ID';
const primaryRegion = 'eu-west-1';

const awsEnv: cdk.Environment = { account, region: primaryRegion };
const usEast1Env: cdk.Environment = { account, region: 'us-east-1' };

const envConfig: Record<string, {
  frontendDomain: string;
  apiDomain: string;
  parentDomain: string;
  stackPrefix: string;
}> = {
  dev: {
    frontendDomain: 'poultrydev.example.com',
    apiDomain: 'api-poultrydev.example.com',
    parentDomain: 'example.com',
    stackPrefix: 'PoultryDev',
  },
  prod: {
    frontendDomain: 'poultry.example.com',
    apiDomain: 'api-poultry.example.com',
    parentDomain: 'example.com',
    stackPrefix: 'PoultryProd',
  },
};

const config = envConfig[envName];
if (!config) {
  throw new Error(`Unknown environment: ${envName}. Use --context env=dev or --context env=prod`);
}

// CloudFront certificate (must be in us-east-1)
const cloudfrontCertStack = new CloudFrontCertStack(
  app,
  `${config.stackPrefix}CloudFrontCertStack`,
  {
    env: usEast1Env,
    crossRegionReferences: true,
    frontendDomain: config.frontendDomain,
    parentDomain: config.parentDomain,
  },
);

// Regional DNS (hosted zone + API cert in eu-west-1)
const dnsStack = new DnsStack(app, `${config.stackPrefix}DnsStack`, {
  env: awsEnv,
  frontendDomain: config.frontendDomain,
  apiDomain: config.apiDomain,
  parentDomain: config.parentDomain,
});

// Database
const databaseStack = new DatabaseStack(app, `${config.stackPrefix}DatabaseStack`, {
  env: awsEnv,
});

// Auth
const authStack = new AuthStack(app, `${config.stackPrefix}AuthStack`, {
  env: awsEnv,
  frontendDomain: config.frontendDomain,
  apiDomain: config.apiDomain,
  envName,
});

// API (uses regional cert for API Gateway custom domain)
const apiStack = new ApiStack(app, `${config.stackPrefix}ApiStack`, {
  env: awsEnv,
  table: databaseStack.table,
  tableName: databaseStack.tableName,
  userPoolId: authStack.userPoolId,
  userPoolClientId: authStack.userPoolClientId,
  userPoolArn: authStack.userPoolArn,
  certificate: dnsStack.apiCertificate,
  hostedZone: dnsStack.hostedZone,
  apiDomain: config.apiDomain,
  frontendDomain: config.frontendDomain,
  envName,
});
apiStack.addDependency(dnsStack);
apiStack.addDependency(databaseStack);
apiStack.addDependency(authStack);

// Frontend (uses us-east-1 cert for CloudFront via cross-region reference)
const frontendStack = new FrontendStack(app, `${config.stackPrefix}FrontendStack`, {
  env: awsEnv,
  crossRegionReferences: true,
  certificate: cloudfrontCertStack.certificate,
  hostedZone: dnsStack.hostedZone,
  frontendDomain: config.frontendDomain,
});
frontendStack.addDependency(dnsStack);
frontendStack.addDependency(cloudfrontCertStack);

app.synth();
