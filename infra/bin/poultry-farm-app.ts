#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DnsStack } from '../lib/dns-stack';
import { DatabaseStack } from '../lib/database-stack';
import { AuthStack } from '../lib/auth-stack';
import { ApiStack } from '../lib/api-stack';
import { FrontendStack } from '../lib/frontend-stack';

const app = new cdk.App();
const envName = app.node.tryGetContext('env') || 'dev';

const envConfig: Record<string, {
  frontendDomain: string;
  apiDomain: string;
  parentDomain: string;
  stackPrefix: string;
}> = {
  dev: {
    frontendDomain: 'dev.poultry-farm-tracker.example.com',
    apiDomain: 'api.dev.poultry-farm-tracker.example.com',
    parentDomain: 'example.com',
    stackPrefix: 'PoultryDev',
  },
  prod: {
    frontendDomain: 'poultry-farm-tracker.example.com',
    apiDomain: 'api.poultry-farm-tracker.example.com',
    parentDomain: 'example.com',
    stackPrefix: 'PoultryProd',
  },
};

const config = envConfig[envName];
if (!config) {
  throw new Error(`Unknown environment: ${envName}. Use --context env=dev or --context env=prod`);
}

// DNS & Certificates (no dependencies)
const dnsStack = new DnsStack(app, `${config.stackPrefix}DnsStack`, {
  frontendDomain: config.frontendDomain,
  apiDomain: config.apiDomain,
  parentDomain: config.parentDomain,
});

// Database (no dependencies)
const databaseStack = new DatabaseStack(app, `${config.stackPrefix}DatabaseStack`, {});

// Auth (needs env config for callback URLs)
const authStack = new AuthStack(app, `${config.stackPrefix}AuthStack`, {
  frontendDomain: config.frontendDomain,
  apiDomain: config.apiDomain,
  envName,
});

// API (needs database, auth, DNS/certs)
const apiStack = new ApiStack(app, `${config.stackPrefix}ApiStack`, {
  table: databaseStack.table,
  tableName: databaseStack.tableName,
  userPoolId: authStack.userPoolId,
  userPoolClientId: authStack.userPoolClientId,
  userPoolArn: authStack.userPoolArn,
  certificate: dnsStack.certificate,
  hostedZone: dnsStack.hostedZone,
  apiDomain: config.apiDomain,
  envName,
});
apiStack.addDependency(dnsStack);
apiStack.addDependency(databaseStack);
apiStack.addDependency(authStack);

// Frontend (needs DNS/certs)
const frontendStack = new FrontendStack(app, `${config.stackPrefix}FrontendStack`, {
  certificate: dnsStack.certificate,
  hostedZone: dnsStack.hostedZone,
  frontendDomain: config.frontendDomain,
});
frontendStack.addDependency(dnsStack);

app.synth();
