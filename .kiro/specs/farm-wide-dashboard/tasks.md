# Implementation Plan: Farm-Wide Dashboard

## Overview

This plan implements the farm-wide dashboard feature incrementally: backend API and batch naming changes first, then property-based tests for correctness properties, followed by frontend components (view toggle, date range selector, farm dashboard view, batch dropdown improvements), and finally test data seeding, Puppeteer UI tests, and invite flow tests. Each task builds on the previous, with checkpoints to validate progress.

## Tasks

- [x] 1. Add GET /farms/dashboard route to API Gateway and dashboard Lambda
  - [x] 1.1 Add the `GET /farms/dashboard` route in `infra/lib/api-stack.ts`
    - Add a new route: `httpApi.addRoutes({ path: '/farms/dashboard', methods: [apigwv2.HttpMethod.GET], integration: dashboardIntegration, authorizer })`
    - This routes farm dashboard requests to the existing `dashboard` Lambda
    - _Requirements: 7.1, 7.4_

  - [x] 1.2 Implement `handleGetFarmDashboard` in `infra/lambda/dashboard/index.ts`
    - Add route matching for `GET /farms/dashboard` in the handler (before the existing batch dashboard match)
    - Extract optional `startDate` and `endDate` query parameters from `event.queryStringParameters`
    - Validate date range: if both provided and `startDate > endDate`, return 400 `INVALID_DATE_RANGE`
    - Query all active batches: `query(farmPK(farmId), 'BATCH#')` then filter `status === 'active'`
    - If no active batches, return zero-value response with empty trend arrays and `activeBatchCount: 0`
    - For each active batch, query all record types in parallel (daily entries, feed, bird sales, egg sales, expenses, home use) using `batchPK(farmId, batchId)`
    - If date range provided, filter records by date before aggregation (record date >= startDate && record date <= endDate)
    - Aggregate core metrics by summing across all batches: totalLiveBirds, totalMortality, totalFeedKg, totalWaterL, totalBirdsSold, totalRemainingStock, totalSalesRevenue, totalFeedCost, totalOtherExpenses, totalCosts, totalProfitOrLoss, totalHomeUseMarketValue
    - Compute financial metrics: totalInvestment = sum(initialInvestment + chickCost + feedCost + otherExpenses), overallROI = (P/I)×100 or null if I=0, overallCostPerBird = C/B or 0 if B=0
    - Merge trend data by date: dailyFeed (sum feedKg per date), revenueVsExpenses (sum revenue and expenses per date), cumulativeProfitLoss (running total)
    - Compute profit allocation using `calculateProfitAllocation(Math.max(0, totalProfitOrLoss))`
    - Return `FarmDashboardResponse` shape as defined in design
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 4.2, 4.3, 4.4, 4.6, 5.1, 5.2, 5.3_

  - [ ]* 1.3 Write unit tests for `handleGetFarmDashboard` in `infra/lambda/dashboard/index.test.ts`
    - Test: no active batches returns zeros and empty arrays
    - Test: single batch returns same values as per-batch dashboard
    - Test: date range with no matching records returns zeros
    - Test: startDate > endDate returns 400
    - Test: missing JWT returns 401
    - Test: user with no farm returns 403
    - _Requirements: 7.1, 7.2, 7.5, 1.5, 2.5, 2.6_

- [x] 2. Implement friendly batch naming in batch-mgmt Lambda
  - [x] 2.1 Modify `handleCreateBatch` in `infra/lambda/batch-mgmt/index.ts` for friendly Batch_Name generation
    - When no `name` is provided (or empty string), generate `{PluralType}-{startDate}-{Suffix}`
    - PluralType: "Broilers" for broiler, "Layers" for layer
    - Query existing batches for the farm, filter to same flockType and startDate, count matches
    - Suffix = `String.fromCharCode(65 + count)` (A, B, C, ...)
    - If user provides a non-empty `name`, use it as-is (override auto-generation)
    - Update the existing name generation line: replace `${flockType === 'broiler' ? 'Broiler' : 'Layer'}-${shortId}` with the new logic
    - _Requirements: 8.1, 8.2, 8.3, 8.5_

  - [ ]* 2.2 Write unit tests for friendly batch naming in `infra/lambda/batch-mgmt/index.test.ts`
    - Test: first batch without name gets suffix "A" (e.g., "Broilers-2026-04-27-A")
    - Test: second same-type same-date batch gets suffix "B"
    - Test: custom name overrides auto-generation
    - Test: different flock types on same date get independent suffixes
    - _Requirements: 8.1, 8.2, 8.5_

- [x] 3. Checkpoint — Backend changes
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Property-based tests for farm dashboard correctness properties
  - [ ]* 4.1 Write property test for farm-wide core metric aggregation
    - **Property 1: Farm-wide core metric aggregation**
    - Generate random arrays of per-batch metrics (liveBirdCount, totalMortality, feedKg, waterL, birdsSold, remainingStock, salesRevenue, feedCost, otherExpenses, homeUseMarketValue, initialInvestment, chickCost)
    - Extract the aggregation logic into a pure function (or test the handler's aggregation directly)
    - Verify each aggregated value equals the sum of per-batch values
    - Add to `infra/lambda/dashboard/index.property.test.ts`
    - Use fast-check with `{ numRuns: 100 }`
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 2.1, 2.2**

  - [ ]* 4.2 Write property test for farm-wide financial formulas
    - **Property 2: Farm-wide financial formulas**
    - Generate random (totalProfitOrLoss, totalInvestment, totalCosts, totalBirdsStocked) tuples including zero cases
    - Verify overallROI = (P/I)×100 when I > 0, null when I = 0
    - Verify overallCostPerBird = C/B when B > 0, 0 when B = 0
    - Add to `infra/lambda/dashboard/index.property.test.ts`
    - **Validates: Requirements 2.3, 2.4, 2.5, 2.6**

  - [ ]* 4.3 Write property test for trend data merge-by-date
    - **Property 3: Trend data merge-by-date**
    - Generate random sets of daily entries across multiple batches with overlapping and non-overlapping dates
    - Run the merge function and verify each date's aggregated value equals the sum of all entries on that date
    - Add to `infra/lambda/dashboard/index.property.test.ts`
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4**

  - [ ]* 4.4 Write property test for date range filtering
    - **Property 4: Date range filtering**
    - Generate random sets of dated records and a random date range [startDate, endDate]
    - Run the filter and verify every included record has a date within the range, every excluded record has a date outside the range
    - Add to `infra/lambda/dashboard/index.property.test.ts`
    - **Validates: Requirements 4.2, 4.3, 7.2**

  - [ ]* 4.5 Write property test for farm-wide profit allocation
    - **Property 5: Farm-wide profit allocation**
    - Generate random profit values (positive, zero, negative)
    - Verify 50/30/20 split for positive values, zeros for non-positive, and that the three values sum to the input (for positive)
    - Add to `infra/lambda/dashboard/index.property.test.ts`
    - **Validates: Requirements 5.1, 5.2, 5.3**

  - [ ]* 4.6 Write property test for batch name generation format and uniqueness
    - **Property 6: Batch name generation format and uniqueness**
    - Generate random (flockType, startDate, existingCount) tuples
    - Run the name generator and verify format matches `{PluralType}-{date}-{letter}` and suffix letter = String.fromCharCode(65 + existingCount)
    - Add to `infra/lambda/batch-mgmt/index.property.test.ts`
    - **Validates: Requirements 8.1, 8.2**

  - [ ]* 4.7 Write property test for batch dropdown ordering and active filtering
    - **Property 7: Batch dropdown ordering and active filtering**
    - Generate random arrays of batches with mixed statuses and dates
    - Run the sort/filter function and verify output contains only active batches sorted by startDate descending
    - Add to `infra/lambda/batch-mgmt/index.property.test.ts`
    - **Validates: Requirements 9.1, 9.4**

- [x] 5. Checkpoint — Property tests
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Implement frontend dashboard view toggle and farm dashboard view
  - [x] 6.1 Create `ViewToggle` component in `frontend/src/components/dashboard/ViewToggle.tsx`
    - Implement a segmented control / tab bar with two options: "Farm Overview" and "Batch View"
    - Accept props: `activeView: 'farm' | 'batch'` and `onViewChange: (view: 'farm' | 'batch') => void`
    - Style as a pill-shaped toggle consistent with the app's existing design (white cards, rounded corners, subtle shadows)
    - Ensure minimum 44px touch target for mobile accessibility
    - _Requirements: 6.1_

  - [x] 6.2 Create `DateRangeSelector` component in `frontend/src/components/dashboard/DateRangeSelector.tsx`
    - Two date inputs (start date, end date) with a "Clear" button
    - Accept props: `startDate: string | null`, `endDate: string | null`, `onChange: (start: string | null, end: string | null) => void`
    - Default to no filter (both null)
    - Style inline with existing dashboard card style
    - _Requirements: 4.1, 4.5_

  - [x] 6.3 Create `FarmDashboardView` component in `frontend/src/components/dashboard/FarmDashboardView.tsx`
    - Call `GET /farms/dashboard` via `apiClient` (with optional startDate/endDate query params)
    - Define `FarmDashboardData` interface matching the API response shape from the design
    - Render `DateRangeSelector` at the top
    - Render aggregated core metric cards using existing `MetricCard` component (totalLiveBirds, totalMortality, totalFeedKg, totalWaterL, totalBirdsSold, totalRemainingStock, totalSalesRevenue, totalFeedCost, totalOtherExpenses, totalCosts, totalProfitOrLoss, totalHomeUseMarketValue)
    - Render aggregated financial metric cards (totalInvestment, overallROI, overallCostPerBird)
    - Render `ProfitAllocationViz` with farm-wide profit allocation values
    - Render trend charts using existing `ChartPanel`: combined feed consumption, revenue vs expenses, cumulative profit/loss
    - Show "No active batches" message when `activeBatchCount === 0`
    - Show zero values and empty charts when date range has no matching records
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 4.2, 4.3, 4.4, 4.6, 5.1, 5.2, 5.3_

  - [x] 6.4 Refactor `DashboardPage.tsx` to integrate view toggle
    - Add `ViewToggle` at the top of the page (below the header, above content)
    - Store active view in state, initialize from `sessionStorage` (default to `'farm'`)
    - Persist view selection to `sessionStorage` on change
    - When `activeView === 'farm'`, render `FarmDashboardView`
    - When `activeView === 'batch'`, render the existing batch dashboard content (extract into `BatchDashboardView` or keep inline)
    - Keep the existing `BatchSelectorDropdown` visible only in Batch View mode
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [x] 7. Improve BatchSelectorDropdown
  - [x] 7.1 Modify `BatchSelectorDropdown.tsx` for sorting, date display, and always-visible behavior
    - Sort batches by `startDate` descending (newest first) instead of default order
    - Display format: `{batchName} [{DD MMM YYYY}]` (e.g., "Broilers-2026-04-27-A [27 Apr 2026]")
    - Format the date using `Intl.DateTimeFormat` or manual formatting for the bracket display
    - Remove the `if (activeBatches.length <= 1) return null;` check — always show the dropdown even with one batch
    - Continue to filter to active batches only
    - Show `Batch_Name` as primary label with `batchId` as secondary info in lighter/smaller text
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 8.4_

- [x] 8. Checkpoint — Frontend changes
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Create test data seeding script
  - [x] 9.1 Create `scripts/seed-data.ts` standalone seeding script
    - Authenticate against the deployed API using Cognito credentials (username/password flow)
    - Accept command-line args for API base URL, Cognito user pool details, and credentials
    - Create batches matching the 4-phase business plan:
      - Phase 1 (months 1-2): 1 pilot broiler batch, 100 birds, 8-10% mortality
      - Phase 2 (months 3-5): Overlapping 100-bird broiler batches, 5% mortality
      - Phase 3 (months 6-9): Add 150 layers alongside broilers
      - Phase 4 (months 10-12): Combined broiler + layer income
    - For each batch, generate via API calls:
      - Daily entries with realistic feed/water consumption curves
      - Mortality events distributed per target rates
      - Feed purchases matching cost structure ($36 starter, $102 grower, $136 finisher)
      - Bird sales at blended $6.20/bird (60/40 retail/wholesale)
      - Egg sales for layers at $3/crate
      - Home use entries (birds for family meals)
      - Expense records (medication $2, labor)
    - Generate layer economics: monthly feed $280, medication/bedding $25, wholesale egg revenue $337.50
    - Include Year 2 scale-up data: 300 broilers, 200 layers targeting $800-$1000/month revenue
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7_

- [x] 10. Checkpoint — Seed script
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Puppeteer UI test suite
  - [x] 11.1 Create Puppeteer test setup in `tests/puppeteer/setup.ts`
    - Browser launch helper (headless Chromium)
    - Auth helper: login via Cognito hosted UI or direct form submission at `https://dev.poultry-farm-tracker.example.com`
    - API base URL: `https://api-poultrydev.example.com`
    - Shared page navigation and wait helpers
    - _Requirements: 12.5, 12.6_

  - [x] 11.2 Create farm dashboard Puppeteer test in `tests/puppeteer/farm-dashboard.test.ts`
    - Login → navigate to dashboard → verify "Farm Overview" is the default tab
    - Verify aggregated metric cards are displayed (check for metric labels)
    - Switch to "Batch View" → verify batch dropdown is visible
    - Switch back to "Farm Overview" → apply a date range filter → verify filtered data renders
    - _Requirements: 12.1_

  - [x] 11.3 Create batch creation Puppeteer test in `tests/puppeteer/batch-creation.test.ts`
    - Login → navigate to batch creation → create a new batch without providing a name
    - Verify the friendly Batch_Name is generated and displayed (format: `{Type}-{YYYY-MM-DD}-{Suffix}`)
    - Create a batch with a custom name → verify custom name is used
    - _Requirements: 12.2_

  - [x] 11.4 Create batch dropdown Puppeteer test in `tests/puppeteer/batch-dropdown.test.ts`
    - Login → navigate to dashboard → switch to Batch View
    - Verify batches are sorted by start date descending (newest first)
    - Verify start dates are displayed in brackets next to batch names
    - _Requirements: 12.3_

  - [x] 11.5 Create invite flow Puppeteer test in `tests/puppeteer/invite-flow.test.ts`
    - Owner generates an invite code with a specified role
    - Sign up a new user with a "+" email alias (e.g., test+operator1@example.com)
    - Join the farm using the invite code
    - Verify role-based access (Operator can access data entry, Viewer can access dashboards only)
    - _Requirements: 12.4_

- [x] 12. Invite flow integration tests
  - [x] 12.1 Create invite flow test in `tests/puppeteer/invite-flow-integration.test.ts`
    - Create test users using "+" email aliases (test+operator1@example.com, test+viewer1@example.com)
    - Use Cognito Admin API to auto-confirm test users
    - Verify Owner can generate an Invite_Code with a specified role
    - Verify new user can sign up, verify email, and join farm using valid Invite_Code
    - Verify Operator user can access data entry forms but not team management
    - Verify Viewer user can access dashboards/reports but not data entry forms
    - Verify expired or already-used Invite_Code is rejected with appropriate error
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [x] 13. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate universal correctness properties from the design document
- The design uses TypeScript throughout (Lambda backend + React/TSX frontend)
- Existing components (MetricCard, ChartPanel, ProfitAllocationViz, AlertBanner) are reused for the farm-wide view
- No new DynamoDB tables or GSIs are needed — the farm dashboard uses existing access patterns
