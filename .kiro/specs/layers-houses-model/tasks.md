# Layers/Houses Model — Implementation Tasks

## Phase 1 Tasks

### 1. Infrastructure: Add GSI-3 to DynamoDB Table
- [x] 1.1 Update `infra/lib/database-stack.ts` to add GSI-3 with partition key `GSI3PK` and sort key `GSI3SK`, projection type `ALL`
- [x] 1.2 Document the manual destroy step in a README section or deploy runbook
- [x] 1.3 Update GSI query helpers in `infra/lambda/shared/db.ts` to support GSI-3 queries
- _Requirements: NFR3, Design §"GSI-3 (new)"_

### 2. Shared Code: Validation Schemas and Helpers
- [x] 2.1 Add Zod schemas to `infra/lambda/shared/validation.ts`:
  - `houseSchema`, `updateHouseSchema`
  - `birdAdditionSchema`
  - `houseDailyEntrySchema`
  - `houseEggSaleSchema`, `houseBirdSaleSchema`
  - `houseFeedPurchaseSchema`, `houseExpenseSchema`
  - `houseVaccinationSchema`, `houseMortalitySchema`, `houseHomeUseSchema`
- [x] 2.2 Add key helpers in `infra/lambda/shared/db.ts`:
  - `housePK(farmId, houseId)` = `FARM#{farmId}#HOUSE#{houseId}`
  - `SK.house(houseId)`, `SK.birdAddition(date, recordId)`
- [x] 2.3 Add `calculateWeightedAverageFlockAge(additions, asOfDate)` to `infra/lambda/shared/calculations.ts`
- [x] 2.4 Unit tests for validation schemas and calculations (Vitest)
- [x] 2.5 Property tests for `calculateWeightedAverageFlockAge` (fast-check)
- _Requirements: R1, R2, R8, NFR2_

### 3. Farm Onboarding: Auto-create Default House
- [x] 3.1 Update `infra/lambda/farm-onboard/index.ts` to create a default House record on farm creation with `name: "Main House"`, `isDefault: true`, `startDate: today`
- [x] 3.2 Return the created houseId in the farm-onboard response
- [x] 3.3 Integration test: farm creation produces both a Farm record and a default House record
- _Requirements: R1.1_

### 4. House Management Lambda
- [x] 4.1 Create `infra/lambda/house-mgmt/index.ts` with handlers for:
  - `POST /houses` — create (owner only)
  - `GET /houses` — list active and archived
  - `GET /houses/{houseId}` — get details
  - `PUT /houses/{houseId}` — update metadata (owner only)
  - `DELETE /houses/{houseId}` — archive (owner only)
- [x] 4.2 Enforce default-house constraints:
  - Only one `isDefault: true` per farm
  - Cannot archive the default house if other houses exist without reassigning default
- [x] 4.3 Unit + integration tests
- [x] 4.4 Register Lambda and routes in `infra/lib/api-stack.ts`
- _Requirements: R1_

### 5. Bird Addition Lambda
- [x] 5.1 Create `infra/lambda/bird-addition/index.ts` with handlers for:
  - `POST /houses/{houseId}/bird-additions` — record addition (owner, operator)
  - `GET /houses/{houseId}/bird-additions` — list sorted by date desc
  - `DELETE /houses/{houseId}/bird-additions/{recordId}` — delete within 24h (owner only)
- [x] 5.2 Validate `totalCost === quantity × costPerBird` (tolerance 0.01)
- [x] 5.3 Unit + integration tests
- [x] 5.4 Register Lambda and routes in `infra/lib/api-stack.ts`
- _Requirements: R2_

### 6. House Daily Entry Lambda
- [x] 6.1 Create `infra/lambda/house-daily-entry/index.ts` with handlers for:
  - `POST /houses/{houseId}/daily` — create/update
  - `GET /houses/{houseId}/daily` — list for house
  - `GET /houses/{houseId}/daily/{date}` — get single entry
- [x] 6.2 On read, compute and return `liveBirdCountAtDate` and `eggProductionRate`
- [x] 6.3 Upsert semantics (overwrite on same date)
- [x] 6.4 Unit + integration tests
- [x] 6.5 Register Lambda and routes in `infra/lib/api-stack.ts`
- _Requirements: R3_

### 7. House Sales Lambdas (Egg + Bird)
- [x] 7.1 Create `infra/lambda/house-egg-sales/index.ts` with POST and GET handlers for `/houses/{id}/egg-sales`
- [x] 7.2 Create `infra/lambda/house-bird-sales/index.ts` with POST and GET handlers for `/houses/{id}/bird-sales` (include `reason` field: cull/end-of-cycle/other)
- [x] 7.3 Unit + integration tests for each
- [x] 7.4 Register Lambdas and routes in `infra/lib/api-stack.ts`
- _Requirements: R4_

### 8. House Feed Purchase and Expense Lambdas
- [x] 8.1 Create `infra/lambda/house-feed-purchase/index.ts`
- [x] 8.2 Create `infra/lambda/house-expenses/index.ts`
- [x] 8.3 Unit + integration tests for each
- [x] 8.4 Register Lambdas and routes in `infra/lib/api-stack.ts`
- _Requirements: R5_

### 9. House Vaccination, Mortality, Home Use Lambdas
- [x] 9.1 Create `infra/lambda/house-vaccination/index.ts`
- [x] 9.2 Create `infra/lambda/house-mortality/index.ts`
- [x] 9.3 Create `infra/lambda/house-home-use/index.ts`
- [x] 9.4 Unit + integration tests for each
- [x] 9.5 Register Lambdas and routes in `infra/lib/api-stack.ts`
- _Requirements: R6, R7_

### 10. House Dashboard Support
- [ ] 10.1 Extend `infra/lambda/dashboard/index.ts` to handle `GET /houses/{houseId}/dashboard`
- [ ] 10.2 Compute and return:
  - liveBirdCount (derived)
  - weightedAverageFlockAgeWeeks
  - totalEggsCollected (today, week, month, all-time)
  - totalFeedKg (same periods)
  - totalRevenue (egg + bird sales)
  - totalCosts (bird purchases + feed + expenses)
  - netProfitOrLoss
  - totalMortality, mortalityRate
- [ ] 10.3 Unit + integration tests
- [ ] 10.4 Register route in `infra/lib/api-stack.ts`
- _Requirements: R8_

### 11. Farm Dashboard Aggregation Update
- [ ] 11.1 Update `handleGetFarmDashboard` in `dashboard` Lambda to aggregate across both batches AND houses
- [ ] 11.2 Include breakdown-by-entity-type in response (batchCount, houseCount, and per-type totals)
- [ ] 11.3 Update existing integration tests; add new ones for mixed broiler+layer farms
- _Requirements: R9_

### 12. Broiler Cleanup: Remove Layer Branching
- [ ] 12.1 Update `infra/lambda/batch-mgmt/index.ts` to reject `flockType: 'layer'` on create with `400 VALIDATION_ERROR`
- [ ] 12.2 Remove the egg-sales Lambda (`infra/lambda/egg-sales/`) and its routes
- [ ] 12.3 Remove `eggsCollected` from the batch daily entry schema and Lambda; it's now house-only
- [ ] 12.4 Remove layer-specific logic from dashboard Lambda's batch path (broiler-only KPIs)
- [ ] 12.5 Update related tests
- _Requirements: R10, NFR4_

### 13. Frontend: House Context and Navigation
- [ ] 13.1 Create `frontend/src/contexts/HouseContext.tsx` mirroring `BatchContext` but for houses (provides `houses`, `activeHouse`, `refreshHouses`)
- [ ] 13.2 Add `HouseProvider` to `App.tsx` alongside `BatchProvider`
- [ ] 13.3 Update `MenuPage.tsx` and `BottomNav.tsx` to include "Houses" entry
- [ ] 13.4 Update menu filtering by role (owner sees manage, operator sees log, viewer sees view)
- _Requirements: R10.1_

### 14. Frontend: House List, Create, Archive
- [ ] 14.1 Create `frontend/src/pages/HouseListPage.tsx` with list view and "+ New House" form
- [ ] 14.2 Show default house with a badge
- [ ] 14.3 Archive button (owner only, with confirmation)
- [ ] 14.4 Route `/houses` in `App.tsx`
- _Requirements: R1_

### 15. Frontend: Bird Additions Page
- [ ] 15.1 Create `frontend/src/pages/BirdAdditionPage.tsx` with form (house selector, date, quantity, costPerBird, supplier, ageAtPlacementWeeks, notes) and list view
- [ ] 15.2 Auto-compute total cost display
- [ ] 15.3 Route `/bird-additions` in `App.tsx`
- _Requirements: R2_

### 16. Frontend: House Daily Entry Form
- [ ] 16.1 Create `frontend/src/components/forms/HouseDailyEntryForm.tsx` (house selector, date, eggsCollected, eggsBroken, feedKg, waterL, mortalityCount, notes)
- [ ] 16.2 Use calendar strip similar to existing DailyEntryForm
- [ ] 16.3 Pre-select default house if user has only one
- [ ] 16.4 Replace/repurpose `DailyEntryPage` to route to batch form or house form based on context
- _Requirements: R3, R10.2_

### 17. Frontend: House Egg Sales and Bird Sales Forms
- [ ] 17.1 Refactor `EggSalesForm.tsx` to target a house (remove the `batches.some((b) => b.flockType === 'layer')` logic)
- [ ] 17.2 Create `HouseBirdSalesForm.tsx` or repurpose existing `BirdSalesForm` with a mode (batch vs house)
- [ ] 17.3 Pre-select default house
- _Requirements: R4, R10.3, R10.4_

### 18. Frontend: House Feed, Expenses, Vaccination, Mortality, Home Use Forms
- [ ] 18.1 Create or refactor forms to target `activeHouse` when in layer context
- [ ] 18.2 Route accordingly from MenuPage
- _Requirements: R5, R6, R7_

### 19. Frontend: House Dashboard
- [ ] 19.1 Create `frontend/src/pages/HouseDashboardPage.tsx` using similar patterns to batch dashboard
- [ ] 19.2 Show MetricCards for live birds, avg flock age, eggs collected, feed, revenue, costs, profit, mortality
- [ ] 19.3 Add basic trend chart for eggs collected over time
- [ ] 19.4 Route `/houses/{houseId}/dashboard` in `App.tsx`
- _Requirements: R8_

### 20. Frontend: Farm Dashboard Update
- [ ] 20.1 Update `FarmDashboardView.tsx` to show combined broiler+layer totals
- [ ] 20.2 Add drill-down toggle: by broiler batches / by layer houses
- _Requirements: R9_

### 21. Deployment
- [ ] 21.1 Confirm GSI-3 is in the CDK DatabaseStack
- [ ] 21.2 Manually destroy existing `PoultryDevDatabaseStack` table (or document in deploy step)
- [ ] 21.3 Merge feature branch to `dev`, confirm GitHub Actions deploy-dev succeeds
- [ ] 21.4 Smoke test: create farm → verify default house → add birds → log daily entry → view dashboard
- [ ] 21.5 Update README with the new model if needed
- _Requirements: NFR3_

## Phase 2 (later — not in this spec's scope)
- Hen-day production rate KPI with 70% threshold alerting
- Egg production trend charts
- Age cohort breakdown drill-down (beyond weighted average)
- Flock age distribution visualization

## Phase 3 (later)
- Molting UI (already in schema): start/end molt, production expectation pause
- Lighting hours daily entry field (already in schema)
- Age-triggered vaccination reminders based on BirdAddition ageAtPlacementWeeks

## Phase 4 (later)
- Feed Purchase vs Allocation split
- Optional `houseId` on broiler batches for house-grouping analytics
- Unified `FlockEvent` entity (cull/partial-sale/full-sale/death)
- Biosecurity records, water additive logs
