# Design Document: Poultry Farm Tracker

## Overview

The Poultry Farm Tracker is a mobile-first, multi-tenant serverless web application that replaces the existing Excel-based Broiler Farm Record-Keeping Toolkit. It enables day-to-day operators (parents on basic smartphones in rural Zimbabwe) to log daily records, purchases, sales, expenses, and health events with minimal taps, while providing a remote owner (in London) with dashboards, KPIs, reports, and alerts.

The system supports both broiler batches (meat birds, 7–8 week cycles) and layer batches (egg production, ongoing). All monetary values are in USD. The architecture is fully serverless on AWS: React SPA on S3/CloudFront, Cognito for auth, API Gateway + Lambda for the API, and DynamoDB single-table design for storage. Infrastructure is defined with AWS CDK.

Key design drivers:
- **Mobile-first**: Parents use basic smartphones on 3G. Every screen must be fast, single-column, large touch targets.
- **Multi-tenant isolation**: Each farm is a tenant. All data access is scoped by farm ID extracted from the JWT.
- **Offline-resilient**: Forms should work with intermittent connectivity (optimistic UI, retry on save).
- **Low cost**: Serverless pay-per-use keeps costs near zero at low scale.
- **Multi-environment**: Separate dev and prod deployments under the `example.com` domain, with environment-specific resource naming and configuration.

## Architecture

```mermaid
graph TB
    subgraph "DNS & TLS"
        R53[Route 53: example.com]
        ACM[ACM Certificate]
    end

    subgraph "Frontend (S3 + CloudFront)"
        CF[CloudFront Distribution]
        S3[S3 Bucket: SPA Assets]
        SPA[React SPA]
        SW[Service Worker / Cache]
    end

    subgraph "Auth"
        COG[AWS Cognito User Pool]
    end

    subgraph "API Layer"
        APIGW[API Gateway HTTP API]
        AUTH[Cognito JWT Authorizer]
    end

    subgraph "Compute"
        L_DAILY[Lambda: dailyEntry]
        L_FEED[Lambda: feedPurchase]
        L_SALES[Lambda: birdSales]
        L_EGGS[Lambda: eggSales]
        L_EXP[Lambda: expenses]
        L_VAC[Lambda: vaccination]
        L_MORT[Lambda: mortality]
        L_INV[Lambda: inventory]
        L_HOME[Lambda: homeUse]
        L_BATCH[Lambda: batchMgmt]
        L_DASH[Lambda: dashboard]
        L_REPORT[Lambda: reports]
        L_TEAM[Lambda: teamMgmt]
        L_FARM[Lambda: farmOnboard]
    end

    subgraph "Storage"
        DDB[(DynamoDB Single Table)]
    end

    R53 -->|A/AAAA alias| CF
    ACM -->|TLS cert| CF
    CF --> S3
    SPA --> COG
    SPA --> APIGW
    APIGW --> AUTH
    AUTH --> COG
    APIGW --> L_DAILY
    APIGW --> L_FEED
    APIGW --> L_SALES
    APIGW --> L_EGGS
    APIGW --> L_EXP
    APIGW --> L_VAC
    APIGW --> L_MORT
    APIGW --> L_INV
    APIGW --> L_HOME
    APIGW --> L_BATCH
    APIGW --> L_DASH
    APIGW --> L_REPORT
    APIGW --> L_TEAM
    APIGW --> L_FARM
    L_DAILY --> DDB
    L_FEED --> DDB
    L_SALES --> DDB
    L_EGGS --> DDB
    L_EXP --> DDB
    L_VAC --> DDB
    L_MORT --> DDB
    L_INV --> DDB
    L_HOME --> DDB
    L_BATCH --> DDB
    L_DASH --> DDB
    L_REPORT --> DDB
    L_TEAM --> DDB
    L_FARM --> DDB
```

### Request Flow

1. User navigates to the custom domain (e.g., `poultry-farm-tracker.example.com` for production or `dev.poultry-farm-tracker.example.com` for dev/test)
2. Route 53 resolves the subdomain to the CloudFront distribution via an A/AAAA alias record
3. CloudFront serves the React SPA from S3, using the ACM certificate for HTTPS
4. SPA authenticates via Cognito (signup/login), receives JWT tokens
5. All API calls include the JWT in the Authorization header
6. API Gateway validates the JWT via the Cognito authorizer
7. The matched Lambda extracts `farmId` and `role` from the JWT claims (or from a DynamoDB user profile lookup)
8. Lambda performs authorization checks (role-based), validates input, reads/writes DynamoDB
9. All DynamoDB queries are scoped by `farmId` partition key — enforcing tenant isolation at the data layer

### Lambda Grouping

Rather than one Lambda per entity, we group into logical function bundles to reduce cold starts and deployment complexity:

| Lambda Function | Routes Handled |
|---|---|
| `farmOnboard` | POST /farms, GET /farms/me |
| `batchMgmt` | POST /batches, GET /batches, PUT /batches/{id}, GET /batches/{id}/compare |
| `dailyEntry` | POST /batches/{id}/daily, GET /batches/{id}/daily, GET /batches/{id}/daily/{date} |
| `feedPurchase` | POST /batches/{id}/feed, GET /batches/{id}/feed |
| `birdSales` | POST /batches/{id}/bird-sales, GET /batches/{id}/bird-sales |
| `eggSales` | POST /batches/{id}/egg-sales, GET /batches/{id}/egg-sales |
| `expenses` | POST /batches/{id}/expenses, GET /batches/{id}/expenses |
| `vaccination` | POST /batches/{id}/vaccinations, GET /batches/{id}/vaccinations |
| `mortality` | POST /batches/{id}/mortality, GET /batches/{id}/mortality |
| `inventory` | POST /farms/inventory, GET /farms/inventory |
| `homeUse` | POST /batches/{id}/home-use, GET /batches/{id}/home-use |
| `dashboard` | GET /batches/{id}/dashboard |
| `reports` | GET /batches/{id}/report, GET /farms/monthly-report |
| `teamMgmt` | POST /farms/invites, GET /farms/team, PUT /farms/team/{userId}, DELETE /farms/team/{userId} |


### Domain & DNS Configuration

The application uses subdomains under the existing `example.com` domain, which is already managed in AWS Route 53. A dedicated domain may be purchased later, but the CDK design abstracts the domain name so switching requires only a config change.

#### Environment Domains

| Environment | Frontend Domain | API Domain |
|---|---|---|
| Production | `poultry-farm-tracker.example.com` | `api.poultry-farm-tracker.example.com` |
| Development | `dev.poultry-farm-tracker.example.com` | `api.dev.poultry-farm-tracker.example.com` |

#### DNS Architecture

```mermaid
graph LR
    subgraph "Route 53: example.com (existing hosted zone)"
        HZ[Hosted Zone: example.com]
        A_PROD[A/AAAA: poultry-farm-tracker]
        A_DEV[A/AAAA: dev.poultry-farm-tracker]
        A_API_PROD[A/AAAA: api.poultry-farm-tracker]
        A_API_DEV[A/AAAA: api.dev.poultry-farm-tracker]
    end

    subgraph "ACM (us-east-1)"
        CERT_PROD[Certificate: poultry-farm-tracker.example.com + api.poultry-farm-tracker.example.com]
        CERT_DEV[Certificate: dev.poultry-farm-tracker.example.com + api.dev.poultry-farm-tracker.example.com]
    end

    subgraph "CloudFront"
        CF_PROD[Distribution: prod]
        CF_DEV[Distribution: dev]
    end

    subgraph "API Gateway"
        APIGW_PROD[Custom Domain: api.poultry-farm-tracker.example.com]
        APIGW_DEV[Custom Domain: api.dev.poultry-farm-tracker.example.com]
    end

    A_PROD -->|alias| CF_PROD
    A_DEV -->|alias| CF_DEV
    A_API_PROD -->|alias| APIGW_PROD
    A_API_DEV -->|alias| APIGW_DEV
    CERT_PROD --> CF_PROD
    CERT_PROD --> APIGW_PROD
    CERT_DEV --> CF_DEV
    CERT_DEV --> APIGW_DEV
```

#### Route 53 Setup

The `example.com` hosted zone already exists. The CDK stacks look up this existing hosted zone by domain name and create the necessary subdomain records:

- **Frontend records**: A and AAAA alias records pointing to the CloudFront distribution
- **API records**: A and AAAA alias records pointing to the API Gateway custom domain's regional endpoint

No new hosted zones are created. All records are added as subdomains under the existing zone.

#### ACM Certificate Provisioning

Certificates are provisioned in `us-east-1` (required for CloudFront) using DNS validation:

- **Per-environment certificate**: Each environment gets a single ACM certificate with a Subject Alternative Name (SAN) covering both the frontend and API subdomains
  - Prod cert: `poultry-farm-tracker.example.com` + `api.poultry-farm-tracker.example.com`
  - Dev cert: `dev.poultry-farm-tracker.example.com` + `api.dev.poultry-farm-tracker.example.com`
- CDK's `DnsValidatedCertificate` (or `Certificate` with DNS validation) automatically creates the CNAME validation records in the Route 53 hosted zone
- Certificates are created in a cross-region stack (us-east-1) if the main deployment region differs

#### CloudFront Custom Domain Configuration

Each environment's CloudFront distribution is configured with:
- `domainNames`: The environment-specific frontend subdomain (e.g., `poultry-farm-tracker.example.com`)
- `certificate`: The ACM certificate from us-east-1
- `viewerProtocolPolicy`: Redirect HTTP to HTTPS
- Route 53 A/AAAA alias records pointing to the distribution

#### API Gateway Custom Domain Mapping

Each environment's API Gateway HTTP API gets a custom domain:
- **Custom domain name**: `api.poultry-farm-tracker.example.com` (prod) or `api.dev.poultry-farm-tracker.example.com` (dev)
- **Certificate**: The same per-environment ACM certificate (regional cert in the deployment region for API Gateway)
- **API mapping**: Maps the `$default` stage to the custom domain root path
- **Route 53 alias**: A/AAAA records pointing to the API Gateway's regional domain name

Note: API Gateway custom domains require a regional ACM certificate (in the deployment region), while CloudFront requires us-east-1. If the deployment region is not us-east-1, two certificates are needed per environment — one in us-east-1 for CloudFront and one in the deployment region for API Gateway. The CDK stacks handle this automatically.

#### Cognito Callback URLs

The Cognito User Pool App Client callback and logout URLs are environment-aware:

| Environment | Callback URLs | Logout URLs |
|---|---|---|
| Production | `https://poultry-farm-tracker.example.com/auth/callback` | `https://poultry-farm-tracker.example.com/` |
| Development | `https://dev.poultry-farm-tracker.example.com/auth/callback`, `http://localhost:5173/auth/callback` | `https://dev.poultry-farm-tracker.example.com/`, `http://localhost:5173/` |

The dev environment includes `localhost:5173` (Vite dev server) for local development. Production only allows the production domain.

#### Multi-Environment CDK Configuration

The CDK app uses a context-based environment configuration:

```typescript
// bin/poultry-farm-app.ts
const envName = app.node.tryGetContext('env') || 'dev'; // 'dev' | 'prod'

const envConfig = {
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
```

Deployment commands:
- `cdk deploy --context env=dev --all` — deploys the dev environment
- `cdk deploy --context env=prod --all` — deploys the prod environment

Each environment gets its own set of stacks with prefixed names (e.g., `PoultryDevFrontendStack`, `PoultryProdFrontendStack`) so both can coexist in the same AWS account.

#### Frontend Environment Variables

The React SPA reads the API base URL from a build-time environment variable:

```
# .env.development
VITE_API_BASE_URL=https://api.dev.poultry-farm-tracker.example.com

# .env.production
VITE_API_BASE_URL=https://api.poultry-farm-tracker.example.com
```

The API client uses `import.meta.env.VITE_API_BASE_URL` as the base for all fetch calls.

## Components and Interfaces

### Frontend Components (React)

```mermaid
graph TD
    subgraph "App Shell"
        Router[React Router]
        BottomNav[Bottom Navigation Bar]
        AuthProvider[Auth Context Provider]
        FarmProvider[Farm Context Provider]
        BatchProvider[Batch Context Provider]
    end

    subgraph "Auth Screens"
        Login[LoginPage]
        Signup[SignupPage]
        Verify[VerifyEmailPage]
        Choice[FarmChoicePage: Create / Join]
    end

    subgraph "Onboarding"
        FarmWizard[FarmOnboardingWizard]
        JoinFarm[JoinFarmPage: Invite Code Input]
    end

    subgraph "Daily Entry"
        DailyForm[DailyEntryForm]
        CalStrip[CalendarStrip: 14-day]
    end

    subgraph "Transaction Forms"
        FeedForm[FeedPurchaseForm]
        BirdSaleForm[BirdSalesForm]
        EggSaleForm[EggSalesForm]
        ExpenseForm[ExpenseForm]
        VacForm[VaccinationForm]
        MortForm[MortalityDetailForm]
        InvForm[InventoryForm]
        HomeForm[HomeUseForm]
    end

    subgraph "Dashboard & Reports"
        Dash[DashboardPage]
        MetricCard[MetricCard]
        ChartPanel[ChartPanel: Recharts]
        AlertBanner[AlertBanner]
        ProfitAlloc[ProfitAllocationViz]
        BatchSelector[BatchSelectorDropdown]
        ReportPage[ReportsPage]
        BatchCompare[BatchComparisonView]
    end

    subgraph "Settings & Team"
        TeamPage[TeamManagementPage]
        InviteModal[InviteModal]
        BatchList[BatchListPage]
    end

    Router --> Login
    Router --> Signup
    Router --> Verify
    Router --> Choice
    Router --> FarmWizard
    Router --> JoinFarm
    Router --> DailyForm
    Router --> Dash
    Router --> ReportPage
    Router --> TeamPage
    Router --> BatchList

    DailyForm --> CalStrip
    Dash --> MetricCard
    Dash --> ChartPanel
    Dash --> AlertBanner
    Dash --> ProfitAlloc
    Dash --> BatchSelector
```

### Bottom Navigation Structure

| Tab | Icon | Route | Access |
|---|---|---|---|
| Daily Entry | 📝 | `/daily` | Operator, Owner |
| Dashboard | 📊 | `/dashboard` | All roles |
| Menu | ☰ | `/menu` | All roles (items filtered by role) |

The Menu tab opens a list of actions: Feed Purchase, Bird Sales, Egg Sales, Expenses, Vaccination, Mortality, Inventory, Home Use, Reports, Batches, Team (Owner only), Settings.

### API Interface Contracts

All endpoints require `Authorization: Bearer <JWT>`. The API extracts `farmId` from the user's profile. All request/response bodies are JSON.

#### POST /farms
Create a new farm (during onboarding).
```json
// Request
{
  "name": "string",
  "location": "string",
  "contact": "string"
}
// Response 201
{
  "farmId": "string",
  "name": "string",
  "createdAt": "ISO8601"
}
```

#### POST /batches
Create a new batch.
```json
// Request
{
  "flockType": "broiler | layer",
  "name": "string",
  "birdsStocked": "number",
  "startDate": "YYYY-MM-DD",
  "initialInvestment": "number",
  "chickCost": "number",
  "targetMarketWeight": "number | null",
  "expectedLayingAge": "number | null"
}
// Response 201
{
  "batchId": "string",
  "farmId": "string",
  ...fields
}
```

#### POST /batches/{batchId}/daily
Create or update a daily entry.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "feedKg": "number >= 0",
  "waterL": "number >= 0",
  "mortalityCount": "number >= 0 (integer)",
  "eggsCollected": "number >= 0 (integer, layers only)",
  "notes": "string | null"
}
// Response 200 (upsert)
{
  "batchId": "string",
  "date": "YYYY-MM-DD",
  "birdAge": "number (calculated)",
  ...fields
}
```

#### POST /batches/{batchId}/feed
Record a feed purchase.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "feedType": "string",
  "quantityKg": "number > 0",
  "unitPrice": "number > 0",
  "supplier": "string | null",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  "totalCost": "number (calculated)",
  ...fields
}
```

#### POST /batches/{batchId}/bird-sales
Record a bird sale.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "buyerName": "string",
  "quantitySold": "number > 0 (integer)",
  "pricePerBird": "number > 0",
  "paymentMethod": "cash | mobile_money | bank_transfer",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  "totalRevenue": "number (calculated)",
  "liveBirdCount": "number (current)",
  "warning": "string | null (if qty > live birds)"
}
```

#### POST /batches/{batchId}/egg-sales
Record an egg sale (layers only).
```json
// Request
{
  "date": "YYYY-MM-DD",
  "buyerName": "string",
  "cratesSold": "number > 0",
  "pricePerCrate": "number > 0",
  "paymentMethod": "cash | mobile_money | bank_transfer",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  "totalRevenue": "number (calculated)",
  ...fields
}
```

#### POST /batches/{batchId}/expenses
Record an expense.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "category": "labor | medication | utilities | transport | equipment | other",
  "description": "string (required if category=other)",
  "amount": "number > 0",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  ...fields
}
```

#### POST /batches/{batchId}/vaccinations
Record a vaccination event.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "vaccineName": "string (non-empty)",
  "method": "oral | injection | spray | eye_drop",
  "dosage": "string",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  "birdAge": "number (calculated)",
  ...fields
}
```

#### POST /batches/{batchId}/mortality
Record a mortality detail event.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "numberDead": "number > 0 (integer)",
  "suspectedCause": "disease | heat_stress | cold_stress | predator | trampling | unknown | other",
  "actionTaken": "string | null",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  ...fields
}
```

#### POST /farms/inventory
Record an inventory entry (farm-level, not batch-specific).
```json
// Request
{
  "date": "YYYY-MM-DD",
  "itemName": "string",
  "quantityIn": "number >= 0",
  "quantityUsed": "number >= 0",
  "unit": "kg | L | pieces | bags",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  "runningBalance": "number (calculated)",
  ...fields
}
```

#### POST /batches/{batchId}/home-use
Record a home use withdrawal.
```json
// Request
{
  "date": "YYYY-MM-DD",
  "type": "bird | eggs",
  "quantity": "number > 0",
  "reason": "family_meal | gift | other",
  "estimatedPrice": "number | null (required if no prior sales)",
  "notes": "string | null"
}
// Response 201
{
  "recordId": "string",
  "marketValue": "number (calculated from avg price or estimate)",
  ...fields
}
```

#### GET /batches/{batchId}/dashboard
Returns all computed metrics for the dashboard.
```json
// Response 200
{
  "batchId": "string",
  "flockType": "broiler | layer",
  "core": {
    "liveBirdCount": "number",
    "totalMortality": "number",
    "mortalityRate": "number",
    "totalFeedKg": "number",
    "totalWaterL": "number",
    "totalBirdsSold": "number",
    "remainingStock": "number",
    "totalSalesRevenue": "number",
    "totalFeedCost": "number",
    "totalOtherExpenses": "number",
    "totalCosts": "number",
    "profitOrLoss": "number",
    "homeUseMarketValue": "number"
  },
  "financial": {
    "totalInvestment": "number",
    "roi": "number | null",
    "costPerBird": "number | null",
    "revenuePerBirdSold": "number | null",
    "profitPerBirdSold": "number | null"
  },
  "broilerKpis": { "fcr": "number | null", "daysRemaining": "number", "projectedRevenue": "number", "retailWholesaleMix": "object", "costBreakdown": "object" },
  "layerKpis": { "eggProductionRate": "number | null", "eggsPerBirdPerDay": "number | null", "eggRevenueFeedCostRatio": "number | null", "cratesPerDayAvg": "number | null" },
  "profitAllocation": { "reinvestment": "number", "emergencyReserve": "number", "parentsSalary": "number" },
  "trends": { "dailyFeed": [], "mortalityTrend": [], "revenueVsExpenses": [], "cumulativeProfitLoss": [], "eggProduction": [] },
  "alerts": []
}
```

#### POST /farms/invites
Generate an invite code (Owner only).
```json
// Request
{ "role": "operator | viewer" }
// Response 201
{
  "inviteCode": "string",
  "inviteLink": "string",
  "expiresAt": "ISO8601",
  "role": "string"
}
```

#### GET /farms/team
List team members (Owner only).
```json
// Response 200
{
  "members": [
    { "userId": "string", "name": "string", "email": "string", "role": "string", "joinDate": "ISO8601" }
  ]
}
```


## Data Models

### DynamoDB Single-Table Design

All data lives in one DynamoDB table (`PoultryFarmTable`) with a composite primary key and several GSIs for access patterns.

**Primary Key**: `PK` (partition key), `SK` (sort key)

**GSI-1**: `GSI1PK`, `GSI1SK` — for user lookups and invite code lookups
**GSI-2**: `GSI2PK`, `GSI2SK` — for date-range queries across record types

#### Entity Key Patterns

| Entity | PK | SK | GSI1PK | GSI1SK | GSI2PK | GSI2SK |
|---|---|---|---|---|---|---|
| Farm | `FARM#{farmId}` | `META` | — | — | — | — |
| User Profile | `FARM#{farmId}` | `USER#{userId}` | `USER#{userId}` | `FARM#{farmId}` | — | — |
| Invite Code | `FARM#{farmId}` | `INVITE#{code}` | `INVITE#{code}` | `FARM#{farmId}` | — | — |
| Batch | `FARM#{farmId}` | `BATCH#{batchId}` | — | — | — | — |
| Daily Entry | `FARM#{farmId}#BATCH#{batchId}` | `DAILY#{date}` | — | — | `FARM#{farmId}` | `DAILY#{date}` |
| Feed Purchase | `FARM#{farmId}#BATCH#{batchId}` | `FEED#{date}#{recordId}` | — | — | `FARM#{farmId}` | `FEED#{date}#{recordId}` |
| Bird Sale | `FARM#{farmId}#BATCH#{batchId}` | `BIRDSALE#{date}#{recordId}` | — | — | `FARM#{farmId}` | `BIRDSALE#{date}#{recordId}` |
| Egg Sale | `FARM#{farmId}#BATCH#{batchId}` | `EGGSALE#{date}#{recordId}` | — | — | `FARM#{farmId}` | `EGGSALE#{date}#{recordId}` |
| Expense | `FARM#{farmId}#BATCH#{batchId}` | `EXPENSE#{date}#{recordId}` | — | — | `FARM#{farmId}` | `EXPENSE#{date}#{recordId}` |
| Vaccination | `FARM#{farmId}#BATCH#{batchId}` | `VAC#{date}#{recordId}` | — | — | `FARM#{farmId}` | `VAC#{date}#{recordId}` |
| Mortality Detail | `FARM#{farmId}#BATCH#{batchId}` | `MORT#{date}#{recordId}` | — | — | `FARM#{farmId}` | `MORT#{date}#{recordId}` |
| Inventory | `FARM#{farmId}` | `INV#{itemName}#{date}#{recordId}` | — | — | — | — |
| Home Use | `FARM#{farmId}#BATCH#{batchId}` | `HOMEUSE#{date}#{recordId}` | — | — | `FARM#{farmId}` | `HOMEUSE#{date}#{recordId}` |

#### Access Patterns

| Access Pattern | Operation | Key Condition |
|---|---|---|
| Get farm metadata | GetItem | PK=`FARM#{farmId}`, SK=`META` |
| List batches for farm | Query | PK=`FARM#{farmId}`, SK begins_with `BATCH#` |
| Get batch details | GetItem | PK=`FARM#{farmId}`, SK=`BATCH#{batchId}` |
| Get daily entries for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `DAILY#` |
| Get daily entry for specific date | GetItem | PK=`FARM#{farmId}#BATCH#{batchId}`, SK=`DAILY#{date}` |
| Get feed purchases for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `FEED#` |
| Get bird sales for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `BIRDSALE#` |
| Get egg sales for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `EGGSALE#` |
| Get expenses for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `EXPENSE#` |
| Get vaccinations for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `VAC#` |
| Get mortality details for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `MORT#` |
| Get home use for batch | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `HOMEUSE#` |
| Get inventory for farm | Query | PK=`FARM#{farmId}`, SK begins_with `INV#` |
| Get inventory for specific item | Query | PK=`FARM#{farmId}`, SK begins_with `INV#{itemName}#` |
| Look up user's farms | Query GSI-1 | GSI1PK=`USER#{userId}` |
| Look up invite code | Query GSI-1 | GSI1PK=`INVITE#{code}` |
| Get all records for farm in date range | Query GSI-2 | GSI2PK=`FARM#{farmId}`, GSI2SK between `{type}#{startDate}` and `{type}#{endDate}` |
| List team members | Query | PK=`FARM#{farmId}`, SK begins_with `USER#` |

#### Entity Schemas

**Farm**
```json
{
  "PK": "FARM#{farmId}",
  "SK": "META",
  "farmId": "uuid",
  "name": "string",
  "location": "string",
  "contact": "string",
  "ownerId": "string",
  "createdAt": "ISO8601"
}
```

**User Profile**
```json
{
  "PK": "FARM#{farmId}",
  "SK": "USER#{userId}",
  "GSI1PK": "USER#{userId}",
  "GSI1SK": "FARM#{farmId}",
  "userId": "string",
  "email": "string",
  "name": "string",
  "role": "owner | operator | viewer",
  "farmId": "string",
  "joinDate": "ISO8601"
}
```

**Invite Code**
```json
{
  "PK": "FARM#{farmId}",
  "SK": "INVITE#{code}",
  "GSI1PK": "INVITE#{code}",
  "GSI1SK": "FARM#{farmId}",
  "code": "string (8-char alphanumeric)",
  "role": "operator | viewer",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601",
  "expiresAt": "ISO8601 (7 days from creation)",
  "used": "boolean",
  "usedBy": "string | null"
}
```

**Batch**
```json
{
  "PK": "FARM#{farmId}",
  "SK": "BATCH#{batchId}",
  "batchId": "uuid",
  "farmId": "string",
  "flockType": "broiler | layer",
  "name": "string",
  "birdsStocked": "number",
  "startDate": "YYYY-MM-DD",
  "initialInvestment": "number",
  "chickCost": "number",
  "targetMarketWeight": "number | null",
  "expectedLayingAge": "number | null",
  "status": "active | archived",
  "createdAt": "ISO8601",
  "createdBy": "string (userId)"
}
```

**Daily Entry**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "DAILY#{date}",
  "GSI2PK": "FARM#{farmId}",
  "GSI2SK": "DAILY#{date}",
  "batchId": "string",
  "date": "YYYY-MM-DD",
  "birdAge": "number (calculated: date - startDate)",
  "feedKg": "number",
  "waterL": "number",
  "mortalityCount": "number",
  "eggsCollected": "number | null (layers only)",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "updatedAt": "ISO8601"
}
```

**Feed Purchase**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "FEED#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "feedType": "string",
  "quantityKg": "number",
  "unitPrice": "number",
  "totalCost": "number (calculated: quantityKg × unitPrice)",
  "supplier": "string | null",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Bird Sale**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "BIRDSALE#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "buyerName": "string",
  "quantitySold": "number",
  "pricePerBird": "number",
  "totalRevenue": "number (calculated: quantitySold × pricePerBird)",
  "paymentMethod": "cash | mobile_money | bank_transfer",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Egg Sale**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "EGGSALE#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "buyerName": "string",
  "cratesSold": "number",
  "pricePerCrate": "number",
  "totalRevenue": "number (calculated: cratesSold × pricePerCrate)",
  "paymentMethod": "cash | mobile_money | bank_transfer",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Expense**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "EXPENSE#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "category": "labor | medication | utilities | transport | equipment | other",
  "description": "string",
  "amount": "number",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Vaccination**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "VAC#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "vaccineName": "string",
  "method": "oral | injection | spray | eye_drop",
  "dosage": "string",
  "birdAge": "number (calculated)",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Mortality Detail**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "MORT#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "numberDead": "number",
  "suspectedCause": "disease | heat_stress | cold_stress | predator | trampling | unknown | other",
  "actionTaken": "string | null",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Inventory**
```json
{
  "PK": "FARM#{farmId}",
  "SK": "INV#{itemName}#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "itemName": "string",
  "quantityIn": "number",
  "quantityUsed": "number",
  "unit": "kg | L | pieces | bags",
  "runningBalance": "number (calculated server-side)",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

**Home Use**
```json
{
  "PK": "FARM#{farmId}#BATCH#{batchId}",
  "SK": "HOMEUSE#{date}#{recordId}",
  "recordId": "uuid",
  "date": "YYYY-MM-DD",
  "type": "bird | eggs",
  "quantity": "number",
  "reason": "family_meal | gift | other",
  "marketValue": "number (calculated from avg selling price or user estimate)",
  "notes": "string | null",
  "createdBy": "string (userId)",
  "createdAt": "ISO8601"
}
```

### CDK Infrastructure Layout

```
infra/
├── bin/
│   └── poultry-farm-app.ts          # CDK app entry point (env context: dev | prod)
├── lib/
│   ├── dns-stack.ts                  # Route 53 hosted zone lookup, ACM certificates, DNS records
│   ├── auth-stack.ts                 # Cognito User Pool, App Client (env-aware callback URLs)
│   ├── api-stack.ts                  # API Gateway, Lambda functions, IAM roles, custom domain mapping
│   ├── database-stack.ts             # DynamoDB table, GSIs
│   └── frontend-stack.ts             # S3 bucket, CloudFront distribution with custom domain + ACM cert
├── lambda/
│   ├── shared/
│   │   ├── db.ts                     # DynamoDB client, helper functions
│   │   ├── auth.ts                   # JWT claim extraction, role checks
│   │   ├── validation.ts             # Input validation schemas (Zod)
│   │   └── response.ts              # Standard HTTP response builders
│   ├── farm-onboard/index.ts
│   ├── batch-mgmt/index.ts
│   ├── daily-entry/index.ts
│   ├── feed-purchase/index.ts
│   ├── bird-sales/index.ts
│   ├── egg-sales/index.ts
│   ├── expenses/index.ts
│   ├── vaccination/index.ts
│   ├── mortality/index.ts
│   ├── inventory/index.ts
│   ├── home-use/index.ts
│   ├── dashboard/index.ts
│   ├── reports/index.ts
│   └── team-mgmt/index.ts
└── cdk.json
```

#### CDK Stack Dependency Order

```mermaid
graph TD
    DNS[DnsStack: Route 53 lookup + ACM certs] --> FE[FrontendStack: S3 + CloudFront + alias records]
    DNS --> API[ApiStack: API Gateway + custom domain + alias records]
    DB[DatabaseStack: DynamoDB] --> API
    DNS --> AUTH[AuthStack: Cognito with env-aware callbacks]
    AUTH --> API
```

The `DnsStack` is the foundation — it looks up the existing `example.com` hosted zone and provisions ACM certificates. Other stacks consume the hosted zone and certificate references to configure custom domains and create DNS records.

#### dns-stack.ts Responsibilities

- Look up the existing Route 53 hosted zone for `example.com` using `HostedZone.fromLookup()`
- Provision an ACM certificate in us-east-1 (for CloudFront) with SANs for both frontend and API subdomains
- Provision a regional ACM certificate (if deployment region ≠ us-east-1) for API Gateway custom domain
- Export the hosted zone, certificates as stack outputs consumed by other stacks

#### frontend-stack.ts Updates

- Accept the ACM certificate and hosted zone as constructor props
- Configure CloudFront `ViewerCertificate` with the custom domain and ACM cert
- Create Route 53 A/AAAA alias records pointing to the CloudFront distribution
- S3 bucket uses OAC (Origin Access Control) — no public access

#### api-stack.ts Updates

- Create an API Gateway custom domain name using the regional ACM certificate
- Create an API mapping from the custom domain to the `$default` stage
- Create Route 53 A/AAAA alias records pointing to the API Gateway regional endpoint

#### auth-stack.ts Updates

- Accept the environment name and frontend domain as constructor props
- Configure Cognito App Client callback URLs based on environment (include localhost for dev)
- Configure Cognito App Client logout URLs based on environment

### Frontend Project Layout

```
frontend/
├── public/
│   ├── manifest.json                 # PWA manifest (app name, icons, display: standalone)
│   ├── icons/                        # PWA icons (192x192, 512x512)
│   └── favicon.ico
├── src/
│   ├── api/                          # API client functions (fetch wrappers)
│   ├── components/
│   │   ├── ui/                       # Reusable UI primitives (Button, Input, Card, etc.)
│   │   ├── forms/                    # DailyEntryForm, FeedForm, SalesForm, etc.
│   │   ├── dashboard/                # MetricCard, ChartPanel, AlertBanner, ProfitAlloc
│   │   └── layout/                   # BottomNav, AppShell, PageHeader
│   ├── contexts/                     # AuthContext, FarmContext, BatchContext
│   ├── hooks/                        # useAuth, useBatch, useDashboard, etc.
│   ├── pages/                        # Route-level page components
│   ├── utils/                        # Calculation helpers, date utils, formatters
│   │   ├── calculations.ts           # Dashboard metric calculations (pure functions)
│   │   ├── validation.ts             # Form validation rules
│   │   └── formatters.ts             # Currency, date, percentage formatting
│   ├── types/                        # TypeScript interfaces
│   ├── service-worker.ts             # Service worker for app shell caching
│   └── App.tsx
├── package.json
└── vite.config.ts
```

### Key Design Decisions

1. **Upsert for Daily Entries**: Daily entries use `date` as part of the sort key, making them naturally idempotent. PUT semantics — if an entry exists for that date, it's updated; otherwise created. This prevents duplicates and simplifies the backfill flow.

2. **Server-side calculations**: Dashboard metrics, running balances, and auto-calculated fields (totalCost, totalRevenue, birdAge, marketValue) are computed server-side in Lambda. This keeps the frontend thin and ensures consistency.

3. **Inventory at farm level**: Inventory is scoped to the farm (not batch) since feed bags and medications are shared across batches.

4. **Home Use valuation**: Market value is derived from the average selling price across all sales for the batch. If no sales exist yet, the user must provide an estimate. This is stored on the record so historical values don't change when new sales are recorded.

5. **Invite codes as DynamoDB items**: Invite codes are stored in the same table with a GSI for direct lookup by code. The 7-day TTL is enforced at read time (check `expiresAt`), and DynamoDB TTL can auto-delete expired codes.

6. **PWA (Progressive Web App)**: The app includes a `manifest.json` and service worker so users can "Add to Home Screen" on iOS/Android. It opens full-screen without browser chrome, with a custom app icon and name. The service worker caches the app shell for fast loading and basic offline resilience.

6. **Calendar strip data**: The GET daily entries endpoint returns a sparse array of dates with entries. The frontend fills in the 14-day strip by checking which dates have data.

8. **Domain strategy**: Subdomains under `example.com` are used for both dev and prod environments. The CDK configuration abstracts the domain name so that if a dedicated domain (e.g., `poultryfarmtracker.com`) is purchased later, only the `envConfig` object in the CDK app entry point needs to change — no stack code modifications required. Separate ACM certificates per environment avoid cross-environment blast radius.

9. **Separate API subdomain**: The API uses its own subdomain (`api.poultry-farm-tracker.example.com`) rather than a path-based approach (`/api`) on the CloudFront distribution. This cleanly separates the static SPA from the dynamic API, allows independent scaling and caching policies, and simplifies CORS configuration. The frontend's `VITE_API_BASE_URL` environment variable points to the API subdomain.

10. **Multi-environment isolation**: Dev and prod are deployed as separate CDK stack sets in the same AWS account, differentiated by stack name prefixes (`PoultryDev*`, `PoultryProd*`). Each environment has its own DynamoDB table, Cognito user pool, API Gateway, CloudFront distribution, and DNS records. This prevents any dev activity from affecting production.


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The following properties were derived from the acceptance criteria prework analysis. After reflection, redundant properties were consolidated: multiplication formulas across feed/bird-sales/egg-sales combined into one property; positive-number validation across all forms combined; bird age calculation across daily entry/vaccination/onboarding combined; role-based access for Operator/Viewer/Team combined; farm isolation from requirements 1 and 17 combined; alert conditions from requirements 12 and 18 combined; invite code expiry and single-use combined; team management operations combined.

### Property 1: Auto-calculated totals are multiplication of inputs

*For any* feed purchase with quantityKg and unitPrice, *or* bird sale with quantitySold and pricePerBird, *or* egg sale with cratesSold and pricePerCrate, the auto-calculated total (totalCost or totalRevenue) SHALL equal the product of the two input values.

**Validates: Requirements 4.2, 5.2, 6.2**

### Property 2: Input validation rejects invalid values

*For any* data entry form submission where a required-positive field (feed quantityKg, unitPrice, bird sale quantitySold, pricePerBird, egg sale cratesSold, pricePerCrate, expense amount, mortality numberDead) contains a zero, negative, or non-numeric value, the API SHALL return a validation error and not persist the record. Conversely, for any submission with valid positive values, the API SHALL accept and persist the record.

**Validates: Requirements 3.6, 4.3, 5.3, 6.3, 7.2, 9.2**

### Property 3: Bird age calculation

*For any* batch with a start date S and any selected date D where D >= S, the calculated bird age SHALL equal the number of days between S and D (inclusive of day 1). For any date D < S, the bird age SHALL be rejected or flagged as invalid.

**Validates: Requirements 2.4, 3.2, 15.3**

### Property 4: Role-based access control

*For any* API endpoint and any authenticated user, the endpoint SHALL be accessible if and only if the user's role is in the endpoint's allowed roles set. Specifically: Owner can access all endpoints; Operator can access data entry and read endpoints but not team management or farm settings; Viewer can access only read endpoints (dashboard, reports, batch list).

**Validates: Requirements 1.9, 1.10, 1.11, 19.11**

### Property 5: Farm-level data isolation

*For any* two distinct farms A and B, and any authenticated user belonging to farm A, all API queries SHALL return only records where the partition key contains farm A's ID. No records belonging to farm B SHALL ever be returned or accessible.

**Validates: Requirements 1.12, 17.5**

### Property 6: Dashboard core metric calculations

*For any* batch with birdsStocked B, a set of daily entries with mortality counts summing to M, a set of bird sales with quantities summing to S, a set of home use bird withdrawals summing to H, a set of feed purchases with total costs summing to FC, and a set of expenses with amounts summing to OE, and total sales revenue SR:
- liveBirdCount = B - M
- mortalityRate = (M / B) × 100 (or 0 if B = 0)
- remainingStock = (B - M) - S - H
- totalCosts = FC + OE
- profitOrLoss = SR - (FC + OE)

**Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.6**

### Property 7: Profit allocation split

*For any* profit value P >= 0, the profit allocation SHALL compute: reinvestment = P × 0.50, emergencyReserve = P × 0.30, parentsSalary = P × 0.20, and reinvestment + emergencyReserve + parentsSalary = P.

**Validates: Requirements 12.10**

### Property 8: Daily entry upsert idempotence

*For any* batch and date, saving a daily entry twice with different values SHALL result in exactly one record for that date, with the values from the second save. The total count of daily entries for the batch SHALL not increase on the second save.

**Validates: Requirements 3.8**

### Property 9: Inventory running balance

*For any* sequence of N inventory entries for the same item, the running balance after entry k SHALL equal the cumulative sum of (quantityIn - quantityUsed) from entry 0 through entry k. The running balance is computed server-side and stored on each record.

**Validates: Requirements 10.2**

### Property 10: Home use valuation and revenue exclusion

*For any* home use entry of type "bird" with quantity Q and an average selling price of AVG across all bird sales for the batch, the marketValue SHALL equal Q × AVG. *For any* set of records, total sales revenue SHALL sum only bird sale and egg sale records — home use marketValue SHALL NOT be included in sales revenue.

**Validates: Requirements 11.4, 11.5**

### Property 11: Monthly report date filtering

*For any* set of dated records (daily entries, feed purchases, sales, expenses) and any selected month M and year Y, the monthly report totals SHALL sum only records whose date falls within month M of year Y. Records from other months SHALL not be included.

**Validates: Requirements 13.2**

### Property 12: Invite code lifecycle

*For any* invite code, it SHALL be valid for redemption if and only if: (a) it has not been used, AND (b) the current time is before the expiresAt timestamp (7 days from creation). After one successful redemption, the code SHALL be marked as used and any subsequent redemption attempt SHALL fail.

**Validates: Requirements 19.5, 19.6**

### Property 13: Invite code redemption assigns correct farm and role

*For any* valid invite code associated with farm F and role R, when a user redeems the code, the user's profile SHALL be created with farmId = F and role = R.

**Validates: Requirements 1.6**

### Property 14: Alert condition triggers

*For any* batch, the dashboard alerts list SHALL contain:
- A mortality alert if and only if the rolling 7-day mortality rate exceeds 5%
- An egg production alert if and only if the batch is a layer batch and egg production rate < 80%
- A vaccination reminder if and only if a scheduled vaccination is due within 3 days
- A batch-end notification if and only if the batch is a broiler batch and (56 - currentBatchDay) <= 7

**Validates: Requirements 12.13, 18.1, 18.2, 18.3, 18.4**

### Property 15: Owner self-protection

*For any* team management operation where the target user is the farm owner, the API SHALL reject attempts to remove the owner or change the owner's role, returning an error.

**Validates: Requirements 19.10**

### Property 16: Team member removal revokes access

*For any* team member who has been removed from a farm, subsequent API requests by that user for that farm's data SHALL be rejected with an authorization error.

**Validates: Requirements 19.9, 19.12**

### Property 17: Conditional validation for expense "other" category

*For any* expense entry with category "other", the API SHALL require the description field to be non-empty. For any expense with a category other than "other", the description field MAY be empty.

**Validates: Requirements 7.3**

### Property 18: Vaccination records sorted by date descending

*For any* batch with vaccination records, the GET vaccinations endpoint SHALL return records sorted by date in descending order (most recent first).

**Validates: Requirements 8.3**

### Property 19: Batch archival preserves records

*For any* batch that is archived, its status SHALL be "archived" and all associated records (daily entries, sales, expenses, etc.) SHALL remain queryable and unchanged.

**Validates: Requirements 14.2**

### Property 20: DynamoDB key format consistency

*For any* record written to DynamoDB, the partition key SHALL contain the farm ID, and the sort key SHALL encode the record type and relevant identifiers (batch ID, date, record ID) in the documented format. No record SHALL exist with a PK that does not start with "FARM#".

**Validates: Requirements 17.3**

### Property 21: Data provenance tracking

*For any* data entry record (daily entry, feed purchase, bird sale, egg sale, expense, vaccination, mortality detail, inventory, home use), the record SHALL contain a non-empty createdBy field matching the authenticated user's ID.

**Validates: Requirements 19.13, 1.14**

### Property 22: Egg sales restricted to layer batches

*For any* egg sale submission against a batch, the API SHALL accept the submission if and only if the batch's flockType is "layer". Submissions against broiler batches SHALL be rejected.

**Validates: Requirements 6.4**

### Property 23: Bird sale oversell warning

*For any* bird sale where quantitySold exceeds the current live bird count (birdsStocked - totalMortality - totalBirdsSold - totalBirdsHomeUse), the API SHALL return a warning in the response but still persist the record successfully.

**Validates: Requirements 5.4**

### Property 24: Sparse data calculation robustness

*For any* batch with daily entries on a non-contiguous subset of days (e.g., days 1, 3, 7 only), all dashboard calculations (total feed, total water, total mortality, etc.) SHALL sum only the available entries without errors or penalties for missing days.

**Validates: Requirements 15.4**

### Property 25: Broiler FCR calculation

*For any* broiler batch with total feed consumed F kg, surviving bird count SB, and target market weight W kg, the FCR SHALL equal F / (SB × W). If SB = 0 or W = 0, FCR SHALL be null.

**Validates: Requirements 12.8**

### Property 26: Layer egg production rate calculation

*For any* layer batch with total eggs collected E, live bird count LB, and number of days with entries D, the egg production rate SHALL equal (E / (LB × D)) × 100. If LB = 0 or D = 0, the rate SHALL be null.

**Validates: Requirements 12.9**

### Property 27: API schema validation

*For any* API request with a payload that does not conform to the expected schema (missing required fields, wrong types, extra fields), the API SHALL return HTTP 400 with a descriptive error message and SHALL NOT write to DynamoDB.

**Validates: Requirements 17.2, 17.4**


## Error Handling

### API Error Responses

All Lambda functions return standardized error responses:

```json
{
  "statusCode": 400 | 401 | 403 | 404 | 500,
  "body": {
    "error": "ERROR_CODE",
    "message": "Human-readable description"
  }
}
```

| HTTP Code | Error Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Input fails schema validation (missing fields, wrong types, negative numbers) |
| 400 | `INVALID_INVITE_CODE` | Invite code not found, expired, or already used |
| 400 | `DESCRIPTION_REQUIRED` | Expense category is "other" but description is empty |
| 401 | `UNAUTHORIZED` | Missing or invalid JWT token |
| 403 | `FORBIDDEN` | User's role does not permit this action |
| 403 | `FARM_ACCESS_DENIED` | User attempting to access a farm they don't belong to |
| 403 | `SELF_MODIFICATION_DENIED` | Owner attempting to remove themselves or change own role |
| 404 | `BATCH_NOT_FOUND` | Batch ID does not exist or is not in the user's farm |
| 404 | `RECORD_NOT_FOUND` | Requested record does not exist |
| 409 | `BATCH_TYPE_MISMATCH` | Egg sale submitted against a broiler batch |
| 500 | `INTERNAL_ERROR` | DynamoDB write failure or unexpected error |

### Division by Zero Handling

Dashboard calculations guard against division by zero:
- `mortalityRate`: Returns 0 when birdsStocked = 0
- `costPerBird`: Returns 0 when birdsStocked = 0
- `revenuePerBirdSold`: Returns null (displayed as "N/A") when totalBirdsSold = 0
- `profitPerBirdSold`: Returns null (displayed as "N/A") when totalBirdsSold = 0
- `ROI`: Returns null when totalInvestment = 0
- `FCR`: Returns null when survivingBirds = 0 or targetMarketWeight = 0
- `eggProductionRate`: Returns null when liveBirds = 0 or days = 0
- `eggsPerBirdPerDay`: Returns null when liveBirds = 0 or days = 0

### Warnings (Non-Blocking)

Some conditions produce warnings in the response but do not prevent the save:
- Bird sale quantity exceeds live bird count → `warning: "Quantity sold exceeds current live bird count of {N}"`
- Inventory entry results in negative balance → `warning: "Running balance is negative ({N})"`
- Home use with no prior sales and no estimated price → validation error (blocks save, requires estimate)

### Frontend Error Handling

- Network errors: Show a toast "Unable to save. Check your connection and try again." with a retry button
- 401 responses: Redirect to login with "Session expired" message
- 403 responses: Show "You don't have permission for this action"
- 400 responses: Display the specific validation error message near the relevant form field
- 500 responses: Show "Something went wrong. Please try again." with a retry button
- Optimistic UI: Forms show a brief loading state on save, then success confirmation or error

### Offline / Connectivity

- The React SPA uses a service worker to cache the app shell for offline loading
- Data entry forms queue failed saves in localStorage and retry when connectivity returns
- The Calendar Strip shows a "pending sync" indicator for entries saved locally but not yet confirmed by the API

## Testing Strategy

### Dual Testing Approach

Testing uses both unit tests (specific examples and edge cases) and property-based tests (universal properties across generated inputs). Both are complementary and necessary:
- Unit tests catch concrete bugs with specific, readable examples
- Property tests verify general correctness across hundreds of random inputs

### Technology Stack

- **Frontend tests**: Vitest + React Testing Library
- **Backend tests**: Jest (Lambda functions)
- **Property-based testing library**: fast-check (JavaScript/TypeScript)
- **E2E tests**: Playwright (critical flows only)

### Unit Tests

Unit tests verify specific examples, edge cases, and integration points:

- Auth flow: signup creates user, login redirects based on farm association, invalid credentials show generic error
- Onboarding: farm creation assigns Owner role, batch creation stores correct fields
- Daily entry: default mortality is 0, broiler form has no eggs field, layer form has eggs field
- Form structure: each form renders the correct fields for its type
- Calendar strip: correctly marks days with/without entries
- Dashboard: displays "N/A" when totalBirdsSold = 0, displays 0 mortality rate when birdsStocked = 0
- Reports: empty period shows "no records found" message
- Team: Owner sees Team section, Operator/Viewer do not
- Invite: expired code returns error, used code returns error
- API: missing JWT returns 401, wrong farm returns 403

### Property-Based Tests

Property-based tests use the `fast-check` library. Each test generates random inputs and verifies the property holds.

**Configuration:**
- Minimum 100 iterations per property test (`fc.assert(property, { numRuns: 100 })`)
- Each test tagged with a comment: `// Feature: poultry-farm-tracker, Property {N}: {title}`
- Each correctness property is implemented by a single property-based test

**Properties to implement as PBT:**

1. **Property 1**: Generate random (quantity, price) pairs → verify total = quantity × price
2. **Property 2**: Generate random payloads with invalid fields → verify rejection; valid fields → verify acceptance
3. **Property 3**: Generate random (startDate, selectedDate) pairs → verify birdAge = daysDiff
4. **Property 4**: Generate random (role, endpoint) pairs → verify access matches role permissions matrix
5. **Property 5**: Generate random records with two farmIds → verify queries only return matching farm's records
6. **Property 6**: Generate random (birdsStocked, mortality[], sales[], homeUse[], feedCosts[], expenses[]) → verify all dashboard formulas
7. **Property 7**: Generate random profit values → verify 50/30/20 split sums to profit
8. **Property 8**: Generate random daily entries, save twice for same date → verify single record with latest values
9. **Property 9**: Generate random inventory entry sequences → verify running balance = cumulative sum
10. **Property 10**: Generate random sales + home use entries → verify marketValue calculation and revenue exclusion
11. **Property 11**: Generate random dated records + random month/year → verify filtered totals
12. **Property 12**: Generate random invite codes with varying ages and usage → verify validity logic
13. **Property 13**: Generate random invite codes with farm/role → verify user profile after redemption
14. **Property 14**: Generate random batch data triggering/not-triggering alert conditions → verify alerts list
15. **Property 15**: Generate owner removal/role-change attempts → verify rejection
16. **Property 16**: Generate team member removal then access attempt → verify rejection
17. **Property 17**: Generate random expenses with "other" category and varying descriptions → verify conditional validation
18. **Property 18**: Generate random vaccination records → verify descending date sort
19. **Property 19**: Generate batch with records, archive it → verify records still accessible
20. **Property 20**: Generate random records → verify PK/SK format matches documented patterns
21. **Property 21**: Generate random data entries → verify createdBy field present and correct
22. **Property 22**: Generate egg sale attempts against broiler and layer batches → verify acceptance/rejection
23. **Property 23**: Generate bird sales with quantity > live count → verify warning present but record saved
24. **Property 24**: Generate sparse daily entries (random subset of days) → verify dashboard sums only available data
25. **Property 25**: Generate random broiler batch data → verify FCR = totalFeed / (survivingBirds × weight)
26. **Property 26**: Generate random layer batch data → verify eggProductionRate formula
27. **Property 27**: Generate random malformed payloads → verify 400 response and no DynamoDB write

### Test Organization

```
tests/
├── unit/
│   ├── lambda/
│   │   ├── daily-entry.test.ts
│   │   ├── feed-purchase.test.ts
│   │   ├── bird-sales.test.ts
│   │   ├── egg-sales.test.ts
│   │   ├── expenses.test.ts
│   │   ├── vaccination.test.ts
│   │   ├── mortality.test.ts
│   │   ├── inventory.test.ts
│   │   ├── home-use.test.ts
│   │   ├── dashboard.test.ts
│   │   ├── reports.test.ts
│   │   ├── team-mgmt.test.ts
│   │   └── farm-onboard.test.ts
│   └── frontend/
│       ├── components/
│       ├── hooks/
│       └── utils/
├── property/
│   ├── calculations.property.test.ts    # Properties 1, 3, 6, 7, 25, 26
│   ├── validation.property.test.ts      # Properties 2, 17, 22, 27
│   ├── access-control.property.test.ts  # Properties 4, 5, 15, 16
│   ├── data-integrity.property.test.ts  # Properties 8, 9, 10, 20, 21, 24
│   ├── invite-code.property.test.ts     # Properties 12, 13
│   ├── alerts.property.test.ts          # Property 14
│   ├── reports.property.test.ts         # Property 11
│   ├── batch-mgmt.property.test.ts      # Properties 18, 19, 23
└── e2e/
    ├── auth-flow.spec.ts
    ├── daily-entry-flow.spec.ts
    └── dashboard-flow.spec.ts
```

### PBT Library

- **Library**: fast-check (TypeScript)
- **Framework**: Jest (backend), Vitest (frontend)
- **Min iterations**: 100 per property (configured via `{ numRuns: 100 }`)
- **Tag format**: `// Feature: poultry-farm-tracker, Property {N}: {title}`

