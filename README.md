# Poultry Farm Tracker

A mobile-first, serverless web application for small-to-medium poultry farmers to track daily operations, finances, and performance across broiler and layer flocks.

Built for a family poultry operation in Zimbabwe — parents enter daily records on their phones while the remote owner monitors dashboards and reports from anywhere.

## Features

- **Daily record entry** — feed, water, mortality, eggs; progressive disclosure form optimised for 30-second entry on 3G
- **Broiler batches** — full lifecycle from day-old chick placement to sell-off; FCR, cost/bird, projected revenue, 56-day cycle alerts
- **Layer houses** — continuous operations with bird additions, hen-day production KPI, molting support, producing vs pre-lay bird distinction
- **Financial tracking** — feed purchases, bird/egg sales, expenses, home use valued at market price; ROI, profit/loss, 50/30/20 profit allocation
- **Dashboards** — farm-wide overview with broiler/layer breakdown, per-batch and per-house dashboards, date range filtering, trend charts
- **Monthly reports** — combined + separate breakdowns for broilers and layers
- **Team management** — invite codes, role-based access (owner, operator, viewer)
- **Alerts** — high mortality, low production, upcoming laying age, vaccination reminders
- **Multi-batch support** — overlapping broiler runs plus continuous layer houses

## Architecture

```
┌─────────────────┐       ┌─────────────────┐
│  React SPA      │       │  Cognito        │
│  (S3/CloudFront)│◄──────┤  User Pool      │
└────────┬────────┘       └─────────────────┘
         │ JWT
         ▼
┌─────────────────┐       ┌─────────────────┐
│  API Gateway    │──────▶│  Lambda         │
│  (HTTP API v2)  │       │  (TypeScript)   │
└─────────────────┘       └────────┬────────┘
                                   │
                                   ▼
                          ┌─────────────────┐
                          │  DynamoDB       │
                          │  (single-table) │
                          └─────────────────┘
```

### Data model

The app uses a single DynamoDB table with composite PK/SK:

- **Broilers = batches**: `FARM#{farmId}` / `BATCH#{batchId}` — a batch is the full lifecycle of a group of chicks
- **Layers = houses**: `FARM#{farmId}` / `HOUSE#{houseId}` — houses are continuous operations with bird additions over time
- Record types (daily entries, sales, feed purchases etc.) hang off the parent batch or house via scoped SK prefixes
- Three GSIs support farm-wide queries, user-farm lookup, and house-scoped date-range queries

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, React Router, Recharts
- **Auth**: AWS Cognito (email + password, forgot password flow)
- **API**: API Gateway HTTP API v2 + Lambda (Node.js 20, TypeScript)
- **Database**: DynamoDB single-table design with 3 GSIs
- **Validation**: Zod schemas shared across Lambda handlers
- **Infrastructure**: AWS CDK (TypeScript)
- **Testing**: Vitest (unit + property-based with fast-check), Playwright (E2E)
- **CI/CD**: GitHub Actions with path-filtered deploys

## Project Structure

```
poultry-farm-tracker/
├── infra/                    # AWS CDK stacks + Lambda handlers
│   ├── bin/                  # CDK app entry
│   ├── lib/                  # Stack definitions (DNS, DB, Auth, API, Frontend)
│   └── lambda/               # Lambda handlers grouped by domain
├── frontend/                 # React SPA
│   └── src/
│       ├── pages/            # Route components
│       ├── components/       # Reusable UI (forms, dashboard, shell)
│       ├── contexts/         # Auth, Farm, Batch, House contexts
│       └── api/              # API client wrapper
├── scripts/                  # Seed data scripts (Cognito + IAM variants)
├── tests/puppeteer/          # E2E integration tests
└── .github/workflows/        # CI/CD pipelines
```

## Getting Started

### Prerequisites

- Node.js 20+
- AWS account with CLI configured
- A domain with a Route 53 hosted zone
- AWS CDK CLI: `npm install -g aws-cdk`

### Local development

**Frontend**:

```bash
cd frontend
cp .env.development .env.local  # set your API URL + Cognito pool
npm install
npm run dev                     # http://localhost:5173
```

**Backend tests**:

```bash
cd infra
npm install
npx vitest                       # watch mode
npx vitest --run                 # single run
```

### Deployment

The app deploys to two environments: `dev` (on push to `dev` branch) and `prod` (on push to `main`). Each has isolated AWS resources created by CDK.

**First-time setup**:

1. Configure an IAM role for GitHub Actions OIDC. Use `infra/github-actions-trust-policy.json` as a starting point (replace `YOUR_AWS_ACCOUNT_ID` and `YOUR_GITHUB_USERNAME/YOUR_REPO_NAME`).

2. Set the following GitHub Actions variables (Settings → Secrets and variables → Actions → Variables):

   - `AWS_ACCOUNT_ID` — your AWS account ID
   - `AWS_REGION` — defaults to `eu-west-1`
   - `PARENT_DOMAIN` — your Route 53 parent domain (e.g. `example.com`)

3. Set the secret:

   - `AWS_ROLE_ARN` — the ARN of the OIDC-trusted role

4. Push to `dev`. CDK will create all the infrastructure. After the first deploy, grab the stack outputs and set the remaining variables:

   - `DEV_S3_BUCKET`, `DEV_CLOUDFRONT_DIST_ID`
   - `DEV_API_BASE_URL`, `DEV_COGNITO_USER_POOL_ID`, `DEV_COGNITO_CLIENT_ID`
   - (Same set with `PROD_` prefix for the prod environment)

5. Re-run the workflow so the frontend builds with the real Cognito values.

### Manual CDK deploy

```bash
cd infra
npx cdk deploy --all \
  --context env=dev \
  --context parentDomain=example.com
```

### Seeding test data

Two scripts live in `scripts/`:

- `seed-data-iam.ts` — writes directly to DynamoDB using IAM credentials (used by CI)
- `seed-data.ts` — authenticates via Cognito and uses the API (useful locally)

```bash
cd scripts
npm install

# IAM-based (needs AWS credentials)
TABLE_NAME=your-table-name \
FARM_ID=<uuid> \
OWNER_ID=<cognito-sub> \
npx tsx seed-data-iam.ts

# Cognito-based
API_BASE_URL=https://api.example.com \
COGNITO_USER_POOL_ID=eu-west-1_xxx \
COGNITO_CLIENT_ID=xxx \
EMAIL=user@example.com PASSWORD=secret \
npx tsx seed-data.ts
```

## License

Apache 2.0 — see [LICENSE](./LICENSE).
