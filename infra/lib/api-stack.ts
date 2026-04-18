import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as route53Targets from 'aws-cdk-lib/aws-route53-targets';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as apigwv2Authorizers from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as apigwv2Integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as path from 'path';

export interface ApiStackProps extends cdk.StackProps {
  table: dynamodb.ITable;
  tableName: string;
  userPoolId: string;
  userPoolClientId: string;
  userPoolArn: string;
  certificate: acm.ICertificate;
  hostedZone: route53.IHostedZone;
  apiDomain: string;
  frontendDomain: string;
  envName: string;
}

export class ApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const { table, tableName, userPoolId, userPoolClientId, apiDomain, frontendDomain, envName, certificate, hostedZone } = props;

    // --- HTTP API ---
    const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: `poultry-farm-${envName}-api`,
      corsPreflight: {
        allowOrigins: ['*'],
        allowMethods: [apigwv2.CorsHttpMethod.ANY],
        allowHeaders: ['Authorization', 'Content-Type'],
      },
    });

    // --- Cognito JWT Authorizer ---
    const issuer = `https://cognito-idp.${this.region}.amazonaws.com/${userPoolId}`;
    const authorizer = new apigwv2Authorizers.HttpJwtAuthorizer('CognitoAuthorizer', issuer, {
      jwtAudience: [userPoolClientId],
    });

    // --- Shared Lambda environment variables ---
    const commonEnv: Record<string, string> = {
      TABLE_NAME: tableName,
      ENV_NAME: envName,
      USER_POOL_ID: userPoolId,
      USER_POOL_CLIENT_ID: userPoolClientId,
      FRONTEND_DOMAIN: frontendDomain,
    };

    // --- Helper to create a NodejsFunction ---
    const createLambda = (name: string, handlerDir: string): NodejsFunction => {
      const fn = new NodejsFunction(this, name, {
        runtime: lambda.Runtime.NODEJS_20_X,
        entry: path.join(__dirname, '..', 'lambda', handlerDir, 'index.ts'),
        handler: 'handler',
        memorySize: 256,
        timeout: cdk.Duration.seconds(30),
        environment: commonEnv,
        bundling: {
          minify: true,
          sourceMap: true,
          externalModules: ['@aws-sdk/*'],
        },
      });
      table.grantReadWriteData(fn);
      return fn;
    };

    // --- Lambda Functions ---
    const farmOnboardFn = createLambda('FarmOnboardFn', 'farm-onboard');
    const batchMgmtFn = createLambda('BatchMgmtFn', 'batch-mgmt');
    const dailyEntryFn = createLambda('DailyEntryFn', 'daily-entry');
    const feedPurchaseFn = createLambda('FeedPurchaseFn', 'feed-purchase');
    const birdSalesFn = createLambda('BirdSalesFn', 'bird-sales');
    const eggSalesFn = createLambda('EggSalesFn', 'egg-sales');
    const expensesFn = createLambda('ExpensesFn', 'expenses');
    const vaccinationFn = createLambda('VaccinationFn', 'vaccination');
    const mortalityFn = createLambda('MortalityFn', 'mortality');
    const inventoryFn = createLambda('InventoryFn', 'inventory');
    const homeUseFn = createLambda('HomeUseFn', 'home-use');
    const dashboardFn = createLambda('DashboardFn', 'dashboard');
    const reportsFn = createLambda('ReportsFn', 'reports');
    const teamMgmtFn = createLambda('TeamMgmtFn', 'team-mgmt');

    // --- Route Integrations ---
    const farmOnboardIntegration = new apigwv2Integrations.HttpLambdaIntegration('FarmOnboardInt', farmOnboardFn);
    const batchMgmtIntegration = new apigwv2Integrations.HttpLambdaIntegration('BatchMgmtInt', batchMgmtFn);
    const dailyEntryIntegration = new apigwv2Integrations.HttpLambdaIntegration('DailyEntryInt', dailyEntryFn);
    const feedPurchaseIntegration = new apigwv2Integrations.HttpLambdaIntegration('FeedPurchaseInt', feedPurchaseFn);
    const birdSalesIntegration = new apigwv2Integrations.HttpLambdaIntegration('BirdSalesInt', birdSalesFn);
    const eggSalesIntegration = new apigwv2Integrations.HttpLambdaIntegration('EggSalesInt', eggSalesFn);
    const expensesIntegration = new apigwv2Integrations.HttpLambdaIntegration('ExpensesInt', expensesFn);
    const vaccinationIntegration = new apigwv2Integrations.HttpLambdaIntegration('VaccinationInt', vaccinationFn);
    const mortalityIntegration = new apigwv2Integrations.HttpLambdaIntegration('MortalityInt', mortalityFn);
    const inventoryIntegration = new apigwv2Integrations.HttpLambdaIntegration('InventoryInt', inventoryFn);
    const homeUseIntegration = new apigwv2Integrations.HttpLambdaIntegration('HomeUseInt', homeUseFn);
    const dashboardIntegration = new apigwv2Integrations.HttpLambdaIntegration('DashboardInt', dashboardFn);
    const reportsIntegration = new apigwv2Integrations.HttpLambdaIntegration('ReportsInt', reportsFn);
    const teamMgmtIntegration = new apigwv2Integrations.HttpLambdaIntegration('TeamMgmtInt', teamMgmtFn);

    // --- Routes ---
    // farmOnboard: POST /farms, GET /farms/me
    httpApi.addRoutes({ path: '/farms', methods: [apigwv2.HttpMethod.POST], integration: farmOnboardIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/me', methods: [apigwv2.HttpMethod.GET], integration: farmOnboardIntegration, authorizer });

    // batchMgmt: POST /batches, GET /batches, PUT /batches/{id}, GET /batches/{id}/compare
    httpApi.addRoutes({ path: '/batches', methods: [apigwv2.HttpMethod.POST], integration: batchMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches', methods: [apigwv2.HttpMethod.GET], integration: batchMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}', methods: [apigwv2.HttpMethod.PUT], integration: batchMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/compare', methods: [apigwv2.HttpMethod.GET], integration: batchMgmtIntegration, authorizer });

    // dailyEntry: POST /batches/{id}/daily, GET /batches/{id}/daily, GET /batches/{id}/daily/{date}
    httpApi.addRoutes({ path: '/batches/{id}/daily', methods: [apigwv2.HttpMethod.POST], integration: dailyEntryIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/daily', methods: [apigwv2.HttpMethod.GET], integration: dailyEntryIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/daily/{date}', methods: [apigwv2.HttpMethod.GET], integration: dailyEntryIntegration, authorizer });

    // feedPurchase: POST /batches/{id}/feed, GET /batches/{id}/feed
    httpApi.addRoutes({ path: '/batches/{id}/feed', methods: [apigwv2.HttpMethod.POST], integration: feedPurchaseIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/feed', methods: [apigwv2.HttpMethod.GET], integration: feedPurchaseIntegration, authorizer });

    // birdSales: POST /batches/{id}/bird-sales, GET /batches/{id}/bird-sales
    httpApi.addRoutes({ path: '/batches/{id}/bird-sales', methods: [apigwv2.HttpMethod.POST], integration: birdSalesIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/bird-sales', methods: [apigwv2.HttpMethod.GET], integration: birdSalesIntegration, authorizer });

    // eggSales: POST /batches/{id}/egg-sales, GET /batches/{id}/egg-sales
    httpApi.addRoutes({ path: '/batches/{id}/egg-sales', methods: [apigwv2.HttpMethod.POST], integration: eggSalesIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/egg-sales', methods: [apigwv2.HttpMethod.GET], integration: eggSalesIntegration, authorizer });

    // expenses: POST /batches/{id}/expenses, GET /batches/{id}/expenses
    httpApi.addRoutes({ path: '/batches/{id}/expenses', methods: [apigwv2.HttpMethod.POST], integration: expensesIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/expenses', methods: [apigwv2.HttpMethod.GET], integration: expensesIntegration, authorizer });

    // vaccination: POST /batches/{id}/vaccinations, GET /batches/{id}/vaccinations
    httpApi.addRoutes({ path: '/batches/{id}/vaccinations', methods: [apigwv2.HttpMethod.POST], integration: vaccinationIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/vaccinations', methods: [apigwv2.HttpMethod.GET], integration: vaccinationIntegration, authorizer });

    // mortality: POST /batches/{id}/mortality, GET /batches/{id}/mortality
    httpApi.addRoutes({ path: '/batches/{id}/mortality', methods: [apigwv2.HttpMethod.POST], integration: mortalityIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/mortality', methods: [apigwv2.HttpMethod.GET], integration: mortalityIntegration, authorizer });

    // inventory: POST /farms/inventory, GET /farms/inventory
    httpApi.addRoutes({ path: '/farms/inventory', methods: [apigwv2.HttpMethod.POST], integration: inventoryIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/inventory', methods: [apigwv2.HttpMethod.GET], integration: inventoryIntegration, authorizer });

    // homeUse: POST /batches/{id}/home-use, GET /batches/{id}/home-use
    httpApi.addRoutes({ path: '/batches/{id}/home-use', methods: [apigwv2.HttpMethod.POST], integration: homeUseIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/home-use', methods: [apigwv2.HttpMethod.GET], integration: homeUseIntegration, authorizer });

    // dashboard: GET /farms/dashboard, GET /batches/{id}/dashboard
    httpApi.addRoutes({ path: '/farms/dashboard', methods: [apigwv2.HttpMethod.GET], integration: dashboardIntegration, authorizer });
    httpApi.addRoutes({ path: '/batches/{id}/dashboard', methods: [apigwv2.HttpMethod.GET], integration: dashboardIntegration, authorizer });

    // reports: GET /batches/{id}/report, GET /farms/monthly-report
    httpApi.addRoutes({ path: '/batches/{id}/report', methods: [apigwv2.HttpMethod.GET], integration: reportsIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/monthly-report', methods: [apigwv2.HttpMethod.GET], integration: reportsIntegration, authorizer });

    // teamMgmt: POST /farms/invites, POST /farms/join, GET /farms/team, PUT /farms/team/{userId}, DELETE /farms/team/{userId}
    httpApi.addRoutes({ path: '/farms/invites', methods: [apigwv2.HttpMethod.POST], integration: teamMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/join', methods: [apigwv2.HttpMethod.POST], integration: teamMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/team', methods: [apigwv2.HttpMethod.GET], integration: teamMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/team/{userId}', methods: [apigwv2.HttpMethod.PUT], integration: teamMgmtIntegration, authorizer });
    httpApi.addRoutes({ path: '/farms/team/{userId}', methods: [apigwv2.HttpMethod.DELETE], integration: teamMgmtIntegration, authorizer });

    // --- Custom Domain ---
    const domainName = new apigwv2.DomainName(this, 'ApiDomainName', {
      domainName: apiDomain,
      certificate,
    });

    new apigwv2.ApiMapping(this, 'ApiMapping', {
      api: httpApi,
      domainName,
    });

    // Route 53 A record pointing to the API Gateway regional endpoint
    new route53.ARecord(this, 'ApiAliasRecord', {
      zone: hostedZone,
      recordName: apiDomain,
      target: route53.RecordTarget.fromAlias(
        new route53Targets.ApiGatewayv2DomainProperties(
          domainName.regionalDomainName,
          domainName.regionalHostedZoneId,
        ),
      ),
    });

    // CloudFormation outputs
    new cdk.CfnOutput(this, 'ApiUrl', { value: httpApi.apiEndpoint });
    new cdk.CfnOutput(this, 'ApiCustomDomain', { value: `https://${apiDomain}` });
  }
}
