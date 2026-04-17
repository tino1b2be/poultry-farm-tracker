# Design Document: Farm-Wide Dashboard

## Overview

This feature extends the Poultry Farm Tracker with a farm-level aggregation dashboard, friendly batch naming, improved batch selection UX, a date range filter, test data seeding, invite flow testing, and Puppeteer-based UI tests. The core change is a new `GET /farms/dashboard` API endpoint that aggregates metrics across all active batches server-side, paired with a frontend view toggle between "Farm Overview" and "Batch View" on the existing dashboard page.

Key design drivers:
- **Server-side aggregation**: All farm-wide metrics are computed in Lambda to keep the frontend thin and consistent with the existing per-batch dashboard pattern.
- **Additive, not breaking**: The existing `GET /batches/{id}/dashboard` endpoint and Batch View remain unchanged. The farm-wide view is layered on top.
- **Reuse existing components**: `MetricCard`, `ChartPanel`, `ProfitAllocationViz`, and `AlertBanner` are reused for the farm-wide view.
- **Friendly naming convention**: Batch names follow `{Type}-{YYYY-MM-DD}-{Suffix}` format, stored as a `name` field on the Batch entity (already present in the schema).

## Architecture

The farm-wide dashboard adds one new route to the existing `dashboard` Lambda and modifies the `batch-mgmt` Lambda for friendly naming. No new Lambda functions or DynamoDB tables are needed.

```mermaid
graph TB
    subgraph "Frontend"
        DP[DashboardPage]
        VT[ViewToggle: Farm Overview / Batch View]
        DRS[DateRangeSelector]
        FDV[FarmDashboardView]
        BDV[BatchDashboardView - existing]
        BSD[BatchSelectorDropdown - improved]
    end

    subgraph "API Layer"
        APIGW[API Gateway]
        L_DASH[Lambda: dashboard]
        L_BATCH[Lambda: batchMgmt]
    end

    subgraph "Storage"
        DDB[(DynamoDB Single Table)]
    end

    DP --> VT
    VT -->|Farm Overview| FDV
    VT -->|Batch View| BDV
    FDV --> DRS
    FDV --> APIGW
    BDV --> BSD
    BDV --> APIGW
    APIGW --> L_DASH
    APIGW --> L_BATCH
    L_DASH --> DDB
    L_BATCH --> DDB
```

### Route Changes

| Lambda | New Route | Description |
|---|---|---|
| `dashboard` | `GET /farms/dashboard?startDate=&endDate=` | Farm-wide aggregated metrics |
| `batch-mgmt` | (modified) `POST /batches` | Auto-generate friendly `Batch_Name` |

### Request Flow — Farm Dashboard

1. User navigates to Dashboard, sees "Farm Overview" tab (default)
2. Frontend calls `GET /farms/dashboard` (optionally with `startDate` and `endDate` query params)
3. Lambda authenticates via JWT, resolves `farmId` from user profile
4. Lambda queries all active batches for the farm (`PK=FARM#{farmId}`, `SK begins_with BATCH#`, `status=active`)
5. For each active batch, Lambda queries all record types in parallel (daily entries, feed, sales, expenses, mortality, home use)
6. If date range is provided, Lambda filters records to the range before aggregation
7. Lambda computes aggregated core metrics, financial metrics, trend data, and profit allocation
8. Returns the aggregated response to the frontend

## Components and Interfaces

### New/Modified Frontend Components

```mermaid
graph TD
    DP[DashboardPage - modified]
    VT[ViewToggle - new]
    DRS[DateRangeSelector - new]
    FDV[FarmDashboardView - new]
    BDV[BatchDashboardView - extracted from existing]
    BSD[BatchSelectorDropdown - modified]
    MC[MetricCard - reused]
    CP[ChartPanel - reused]
    PAV[ProfitAllocationViz - reused]

    DP --> VT
    DP --> FDV
    DP --> BDV
    FDV --> DRS
    FDV --> MC
    FDV --> CP
    FDV --> PAV
    BDV --> BSD
    BDV --> MC
    BDV --> CP
    BDV --> PAV
```

#### ViewToggle

A tab/segmented control at the top of the dashboard page. Two options: "Farm Overview" and "Batch View". Persists selection in `sessionStorage`. Defaults to "Farm Overview".

```tsx
interface ViewToggleProps {
  activeView: 'farm' | 'batch';
  onViewChange: (view: 'farm' | 'batch') => void;
}
```

#### DateRangeSelector

Two date inputs (start, end) displayed above the farm dashboard metrics. When both are set, the `GET /farms/dashboard` call includes `startDate` and `endDate` query params. A "Clear" button resets to show all data.

```tsx
interface DateRangeSelectorProps {
  startDate: string | null;  // YYYY-MM-DD
  endDate: string | null;    // YYYY-MM-DD
  onChange: (start: string | null, end: string | null) => void;
}
```

#### FarmDashboardView

New component that calls `GET /farms/dashboard`, renders aggregated metric cards, trend charts, and profit allocation using existing `MetricCard`, `ChartPanel`, and `ProfitAllocationViz` components. Shows "No active batches" message when the API returns zero-value data with an empty batches list.

#### BatchSelectorDropdown (modified)

Changes from existing:
- Sort batches by `startDate` descending (newest first)
- Display format: `{batchName} [{DD MMM YYYY}]` (e.g., "Broilers-2026-04-27-A [27 Apr 2026]")
- Always visible even with a single active batch
- Only show active batches (already filtered, but explicitly enforced)

### API Interface — GET /farms/dashboard

```json
// Request
GET /farms/dashboard?startDate=2026-01-01&endDate=2026-06-30
Authorization: Bearer <JWT>

// Response 200
{
  "activeBatchCount": 3,
  "core": {
    "totalLiveBirds": 280,
    "totalMortality": 20,
    "totalFeedKg": 1500.5,
    "totalWaterL": 3200.0,
    "totalBirdsSold": 85,
    "totalRemainingStock": 175,
    "totalSalesRevenue": 527.0,
    "totalFeedCost": 274.0,
    "totalOtherExpenses": 27.0,
    "totalCosts": 301.0,
    "totalProfitOrLoss": 226.0,
    "totalHomeUseMarketValue": 18.60
  },
  "financial": {
    "totalInvestment": 661.0,
    "overallROI": 34.19,
    "overallCostPerBird": 1.00
  },
  "profitAllocation": {
    "reinvestment": 113.0,
    "emergencyReserve": 67.8,
    "parentsSalary": 45.2
  },
  "trends": {
    "dailyFeed": [{ "date": "2026-01-15", "feedKg": 12.5 }],
    "revenueVsExpenses": [{ "date": "2026-01-20", "revenue": 50.0, "expenses": 34.0 }],
    "cumulativeProfitLoss": [{ "date": "2026-01-20", "value": 16.0 }]
  }
}
```

### API Interface — POST /batches (modified)

The existing `POST /batches` endpoint is modified to auto-generate a friendly `Batch_Name` when no `name` is provided:

```json
// Request (no name provided)
{
  "flockType": "broiler",
  "birdsStocked": 100,
  "startDate": "2026-04-27",
  "initialInvestment": 50,
  "chickCost": 120
}

// Response 201
{
  "batchId": "uuid",
  "name": "Broilers-2026-04-27-A",
  ...
}
```

Name generation logic:
1. If user provides a non-empty `name`, use it as-is
2. Otherwise, build `{Type}-{startDate}-{Suffix}` where:
   - Type = "Broilers" or "Layers" (plural form of flockType)
   - Date = the batch `startDate` in YYYY-MM-DD format
   - Suffix = uppercase letter A-Z, determined by counting existing batches of the same type with the same start date in the farm


### Seed Script Design

The seed script is a standalone Node.js/TypeScript script that authenticates against the deployed API and populates a farm with realistic test data matching the 2-year business plan.

```
scripts/
└── seed-data.ts
```

The script:
1. Authenticates as the farm owner using Cognito credentials
2. Creates batches matching the 4-phase plan:
   - Phase 1 (months 1-2): 1 pilot broiler batch, 100 birds, 8-10% mortality
   - Phase 2 (months 3-5): Overlapping 100-bird broiler batches, 5% mortality
   - Phase 3 (months 6-9): Add 150 layers alongside broilers
   - Phase 4 (months 10-12): Combined broiler + layer income
   - Year 2: Scale to 300 broilers, 200 layers
3. For each batch, generates:
   - Daily entries with realistic feed/water consumption curves
   - Mortality events distributed per target rates
   - Feed purchases matching the cost structure ($36 starter, $102 grower, $136 finisher)
   - Bird sales at blended $6.20/bird (60/40 retail/wholesale)
   - Egg sales for layers at $3/crate
   - Home use entries (birds for family meals)
   - Expense records (medication, labor)
4. Uses the deployed API endpoints (not direct DynamoDB writes) to ensure all server-side calculations run

### Puppeteer Test Design

Puppeteer tests run against the deployed dev environment. They are organized as a separate test suite.

```
tests/
└── puppeteer/
    ├── setup.ts          # Browser launch, auth helpers
    ├── farm-dashboard.test.ts
    ├── batch-creation.test.ts
    ├── batch-dropdown.test.ts
    └── invite-flow.test.ts
```

Each test:
- Launches headless Chromium
- Authenticates via the Cognito login page
- Navigates to the relevant page
- Asserts on visible elements and data
- Runs against `https://dev.poultry-farm-tracker.example.com` (frontend) and `https://api-poultrydev.example.com` (API)

### Invite Flow Test Design

The invite flow test creates real Cognito users using "+" email aliases:
- `test+operator1@example.com` — Operator role
- `test+viewer1@example.com` — Viewer role

Test steps:
1. Owner generates invite code with specified role
2. New user signs up with "+" alias email
3. New user verifies email (using Cognito admin API to auto-confirm in test)
4. New user joins farm using invite code
5. Test verifies role-based access (Operator can enter data, Viewer can only read)
6. Test verifies expired/used invite codes are rejected

## Data Models

### Batch Entity — Name Field

The existing Batch entity already has a `name` field. The change is in how it's populated:

**Current behavior**: `name` defaults to `{flockType}-{shortId}` (e.g., "Broiler-A1B2C3D4")

**New behavior**: `name` defaults to `{Type}-{YYYY-MM-DD}-{Suffix}` (e.g., "Broilers-2026-04-27-A")

No schema changes needed. The `name` field on the Batch entity remains a string.

### Farm Dashboard Response Model

The `GET /farms/dashboard` endpoint returns a new response shape. This is not stored in DynamoDB — it's computed on-the-fly from existing batch data.

```typescript
interface FarmDashboardResponse {
  activeBatchCount: number;
  core: {
    totalLiveBirds: number;
    totalMortality: number;
    totalFeedKg: number;
    totalWaterL: number;
    totalBirdsSold: number;
    totalRemainingStock: number;
    totalSalesRevenue: number;
    totalFeedCost: number;
    totalOtherExpenses: number;
    totalCosts: number;
    totalProfitOrLoss: number;
    totalHomeUseMarketValue: number;
  };
  financial: {
    totalInvestment: number;
    overallROI: number | null;       // null if totalInvestment = 0
    overallCostPerBird: number;      // 0 if totalBirdsStocked = 0
  };
  profitAllocation: {
    reinvestment: number;
    emergencyReserve: number;
    parentsSalary: number;
  };
  trends: {
    dailyFeed: Array<{ date: string; feedKg: number }>;
    revenueVsExpenses: Array<{ date: string; revenue: number; expenses: number }>;
    cumulativeProfitLoss: Array<{ date: string; value: number }>;
  };
}
```

### DynamoDB Access Patterns for Farm Dashboard

The farm dashboard endpoint uses existing access patterns — no new GSIs needed:

| Step | Access Pattern | Key Condition |
|---|---|---|
| 1. List active batches | Query | PK=`FARM#{farmId}`, SK begins_with `BATCH#`, filter `status=active` |
| 2. For each batch, get daily entries | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `DAILY#` |
| 3. For each batch, get feed purchases | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `FEED#` |
| 4. For each batch, get bird sales | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `BIRDSALE#` |
| 5. For each batch, get egg sales | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `EGGSALE#` |
| 6. For each batch, get expenses | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `EXPENSE#` |
| 7. For each batch, get home use | Query | PK=`FARM#{farmId}#BATCH#{batchId}`, SK begins_with `HOMEUSE#` |

All queries run in parallel across batches using `Promise.all`. Date range filtering is applied in-memory after fetching records (since SK contains the date, we could optimize with SK range conditions, but the data volume per farm is small enough that in-memory filtering is simpler and sufficient).

### Friendly Name Generation — Suffix Lookup

To determine the suffix letter for a new batch, the `POST /batches` handler:
1. Queries existing batches: `PK=FARM#{farmId}`, `SK begins_with BATCH#`
2. Filters to batches with the same `flockType` and `startDate`
3. Counts matches → suffix = `String.fromCharCode(65 + count)` (A=0, B=1, etc.)

This is a simple count-based approach. Concurrent batch creation on the same date could theoretically produce duplicates, but this is extremely unlikely in practice (single farm owner creating batches).


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The following properties were derived from the acceptance criteria prework analysis. After reflection, redundant properties were consolidated: all core metric aggregation formulas (total live birds, total mortality, total feed, total water, total sold, total remaining stock, total revenue, total costs, total profit/loss, total home use value, total investment) are all simple sums across batches and are combined into one property. ROI and cost-per-bird are distinct division formulas combined into one financial formulas property. All trend merge-by-date criteria (feed, revenue vs expenses, cumulative P/L) use the same merge logic and are combined. Date range filtering for metrics and trends is the same filter applied at different points, combined into one property. Profit allocation is the same 50/30/20 formula from the original design applied to aggregated profit.

### Property 1: Farm-wide core metric aggregation

*For any* set of N active batches, each with known per-batch core metrics (liveBirdCount, totalMortality, totalFeedKg, totalWaterL, totalBirdsSold, remainingStock, totalSalesRevenue, totalFeedCost, totalOtherExpenses, totalCosts, profitOrLoss, homeUseMarketValue), the farm-wide aggregated value for each metric SHALL equal the sum of that metric across all N batches. Additionally, totalInvestment SHALL equal the sum of (initialInvestment + chickCost + feedCost + otherExpenses) across all batches.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 2.1, 2.2**

### Property 2: Farm-wide financial formulas

*For any* set of active batches with aggregated totalProfitOrLoss P, aggregated totalInvestment I, aggregated totalCosts C, and aggregated totalBirdsStocked B:
- overallROI SHALL equal (P / I) × 100 when I > 0, or null when I = 0
- overallCostPerBird SHALL equal C / B when B > 0, or 0 when B = 0

**Validates: Requirements 2.3, 2.4, 2.5, 2.6**

### Property 3: Trend data merge-by-date

*For any* set of active batches with daily entries, feed purchases, sales, and expenses, the farm-wide trend data SHALL merge all entries by date, summing values for dates that appear in multiple batches. Specifically, for any date D, the aggregated feedKg for D SHALL equal the sum of feedKg from all batches' daily entries on date D, and the aggregated revenue for D SHALL equal the sum of all sales revenue on date D across all batches.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4**

### Property 4: Date range filtering

*For any* set of dated records and any date range [startDate, endDate], the farm-wide dashboard SHALL include a record in its aggregation if and only if the record's date falls within the range (inclusive). Records outside the range SHALL NOT contribute to any metric or trend data point.

**Validates: Requirements 4.2, 4.3, 7.2**

### Property 5: Farm-wide profit allocation

*For any* aggregated farm-wide profit P where P > 0, the profit allocation SHALL compute reinvestment = P × 0.50, emergencyReserve = P × 0.30, parentsSalary = P × 0.20, and reinvestment + emergencyReserve + parentsSalary = P. For P <= 0, all three values SHALL be 0.

**Validates: Requirements 5.1, 5.2, 5.3**

### Property 6: Batch name generation format and uniqueness

*For any* batch creation where no custom name is provided, with flockType T and startDate D, and N existing batches of the same type with the same start date in the farm, the generated Batch_Name SHALL equal `{PluralType}-{D}-{Suffix}` where PluralType is "Broilers" for broiler or "Layers" for layer, and Suffix is the uppercase letter at position N in the alphabet (A for 0, B for 1, etc.).

**Validates: Requirements 8.1, 8.2**

### Property 7: Batch dropdown ordering and active filtering

*For any* set of batches with mixed statuses and start dates, the batch selector dropdown SHALL display only batches with status "active", and those batches SHALL be sorted by startDate in descending order (newest first).

**Validates: Requirements 9.1, 9.4**

## Error Handling

### Farm Dashboard API Errors

The `GET /farms/dashboard` endpoint follows the same error response pattern as existing endpoints:

| HTTP Code | Error Code | When |
|---|---|---|
| 400 | `INVALID_DATE_RANGE` | startDate is after endDate, or dates are not in YYYY-MM-DD format |
| 401 | `UNAUTHORIZED` | Missing or invalid JWT token |
| 403 | `FORBIDDEN` | User is not associated with any farm |
| 500 | `INTERNAL_ERROR` | DynamoDB query failure or unexpected error |

### Division by Zero in Aggregation

- `overallROI`: Returns `null` when totalInvestment = 0 (frontend displays "N/A")
- `overallCostPerBird`: Returns `0` when totalBirdsStocked = 0

### Batch Name Generation Edge Cases

- If 26+ batches of the same type exist on the same start date, suffix wraps to "AA", "AB", etc. (unlikely in practice — a farm won't create 26 batches of the same type on the same day)
- If user provides a custom name that matches an auto-generated name of another batch, it's allowed (names are display-only, batchId is the unique identifier)

### Date Range Validation

- If only `startDate` is provided without `endDate`, the API treats it as "from startDate to now"
- If only `endDate` is provided without `startDate`, the API treats it as "from the beginning to endDate"
- If `startDate > endDate`, the API returns 400 `INVALID_DATE_RANGE`

### Empty State Handling

- No active batches: All metrics return 0, all trend arrays return empty, `activeBatchCount` = 0
- No records in date range: Same as no active batches — zeros and empty arrays
- Single batch: Farm dashboard produces the same aggregated values as the per-batch dashboard (since sum of one = the one)

## Testing Strategy

### Dual Testing Approach

Testing uses both unit tests (specific examples and edge cases) and property-based tests (universal properties across generated inputs), consistent with the original design's testing strategy.

### Technology Stack

- **Backend unit/property tests**: Jest + fast-check (consistent with existing Lambda tests)
- **Frontend tests**: Vitest + React Testing Library
- **Property-based testing library**: fast-check
- **E2E/UI tests**: Puppeteer (new, for deployed environment testing)
- **Seed script**: Standalone TypeScript script using the deployed API

### Property-Based Tests

Property-based tests use the `fast-check` library. Each test generates random inputs and verifies the property holds.

**Configuration:**
- Minimum 100 iterations per property test (`fc.assert(property, { numRuns: 100 })`)
- Each test tagged with a comment: `// Feature: farm-wide-dashboard, Property {N}: {title}`
- Each correctness property is implemented by a single property-based test

**Properties to implement as PBT:**

1. **Property 1 — Farm-wide core metric aggregation**: Generate random arrays of per-batch metrics (liveBirdCount, totalMortality, feedKg, waterL, birdsSold, remainingStock, salesRevenue, feedCost, otherExpenses, homeUseMarketValue, initialInvestment, chickCost). Run the aggregation function. Verify each aggregated value equals the sum of per-batch values.

2. **Property 2 — Farm-wide financial formulas**: Generate random (totalProfitOrLoss, totalInvestment, totalCosts, totalBirdsStocked) tuples including zero cases. Verify ROI = (P/I)×100 or null, costPerBird = C/B or 0.

3. **Property 3 — Trend data merge-by-date**: Generate random sets of daily entries across multiple batches with overlapping and non-overlapping dates. Run the merge function. Verify each date's aggregated value equals the sum of all entries on that date.

4. **Property 4 — Date range filtering**: Generate random sets of dated records and a random date range. Run the filter. Verify every included record has a date within the range, and every excluded record has a date outside the range.

5. **Property 5 — Farm-wide profit allocation**: Generate random profit values (positive, zero, negative). Verify 50/30/20 split for positive, zeros for non-positive, and that the three values sum to the input (for positive).

6. **Property 6 — Batch name generation**: Generate random (flockType, startDate, existingCount) tuples. Run the name generator. Verify format matches `{PluralType}-{date}-{letter}` and suffix letter = String.fromCharCode(65 + existingCount).

7. **Property 7 — Batch dropdown ordering**: Generate random arrays of batches with mixed statuses and dates. Run the sort/filter function. Verify output contains only active batches and is sorted by startDate descending.

### Unit Tests

Unit tests verify specific examples, edge cases, and integration points:

- **Farm dashboard endpoint**: No active batches returns zeros; single batch returns same values as batch dashboard; date range with no matching records returns zeros
- **Batch name generation**: Custom name overrides auto-generation; first batch gets suffix "A"; second same-type same-date batch gets "B"
- **Batch dropdown**: Single batch is still visible; format includes date in brackets
- **View toggle**: Defaults to Farm Overview; persists selection in sessionStorage; switching tabs shows correct content
- **Date range selector**: Defaults to no filter; clearing resets to all data
- **Seed script**: Smoke test — script executes without errors and creates expected batch count

### Puppeteer E2E Tests

Puppeteer tests run against the deployed dev environment and verify complete user journeys:

1. **Farm Dashboard journey**: Login → navigate to dashboard → verify Farm Overview is default → verify aggregated metrics visible → switch to Batch View → verify batch dropdown → switch back → apply date range → verify filtered data
2. **Batch creation journey**: Login → create new batch without name → verify friendly name generated → create batch with custom name → verify custom name used
3. **Batch dropdown journey**: Login → navigate to dashboard Batch View → verify batches sorted newest first → verify dates in brackets
4. **Invite flow journey**: Owner generates invite code → new user signs up with "+" alias → verifies email → joins farm → verify role-based access

### Invite Flow Tests

Separate from Puppeteer, these are integration tests that use the Cognito Admin API:

- Create test users with "+" aliases (`test+operator1@example.com`, `test+viewer1@example.com`)
- Auto-confirm users via Cognito admin API
- Generate invite codes, redeem them, verify role assignment
- Verify expired and used codes are rejected

### Test Organization

```
infra/lambda/dashboard/
├── index.ts                          # Modified — add GET /farms/dashboard route
├── index.test.ts                     # Unit tests for farm dashboard
└── index.property.test.ts            # Property tests 1-5 (aggregation, formulas, trends, filtering, allocation)

infra/lambda/batch-mgmt/
├── index.ts                          # Modified — friendly name generation
├── index.test.ts                     # Unit tests for batch name generation
└── index.property.test.ts            # Property tests 6-7 (name generation, dropdown ordering)

tests/puppeteer/
├── setup.ts                          # Browser launch, auth helpers
├── farm-dashboard.test.ts            # Puppeteer test 1
├── batch-creation.test.ts            # Puppeteer test 2
├── batch-dropdown.test.ts            # Puppeteer test 3
└── invite-flow.test.ts              # Puppeteer test 4

scripts/
└── seed-data.ts                      # Standalone seed script
```

### PBT Library

- **Library**: fast-check (TypeScript)
- **Framework**: Jest (backend Lambda tests)
- **Min iterations**: 100 per property (configured via `{ numRuns: 100 }`)
- **Tag format**: `// Feature: farm-wide-dashboard, Property {N}: {title}`
