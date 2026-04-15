# Implementation Plan: Poultry Farm Tracker

## Overview

This plan implements the Poultry Farm Tracker as a mobile-first serverless web application using React (Vite) for the frontend, AWS CDK for infrastructure, and Lambda + DynamoDB for the backend. Tasks are organized to build infrastructure first, then shared backend logic, then API endpoints with their forms, and finally the dashboard/reports layer. Each task builds incrementally on previous work.

## Tasks

- [ ] 1. Initialize project structure and shared utilities
  - [x] 1.1 Scaffold the monorepo with `infra/`, `frontend/`, and `infra/lambda/` directories
    - Initialize `infra/` as a CDK TypeScript project with `bin/poultry-farm-app.ts` and `lib/` stacks
    - Initialize `frontend/` as a Vite + React + TypeScript project
    - Create `infra/lambda/shared/` directory with placeholder files: `db.ts`, `auth.ts`, `validation.ts`, `response.ts`
    - Set up `tsconfig.json` for each sub-project
    - Add shared dev dependencies: `vitest`, `fast-check`, `zod`, `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`
    - _Requirements: 17.6_

  - [x] 1.2 Implement Lambda shared utilities
    - Create `infra/lambda/shared/response.ts` with standardized HTTP response builders (200, 201, 400, 401, 403, 404, 500) matching the error response schema from the design
    - Create `infra/lambda/shared/db.ts` with DynamoDB document client singleton, helper functions for `getItem`, `putItem`, `query`, `updateItem` scoped by table name from environment variable
    - Create `infra/lambda/shared/auth.ts` with `extractClaims(event)` to parse JWT claims from API Gateway event, `getUserProfile(userId)` to look up user profile from DynamoDB via GSI-1, and `checkRole(userRole, allowedRoles)` for role-based access checks
    - Create `infra/lambda/shared/validation.ts` with Zod schemas for all API request bodies: farm creation, batch creation, daily entry, feed purchase, bird sale, egg sale, expense, vaccination, mortality, inventory, home use, invite
    - _Requirements: 17.1, 17.2, 17.4, 1.9, 1.10, 1.11, 1.14_

  - [ ]* 1.3 Write property tests for shared validation logic
    - **Property 2: Input validation rejects invalid values** — Generate random payloads with zero/negative/non-numeric values for required-positive fields and verify Zod schemas reject them; generate valid payloads and verify acceptance
    - **Property 17: Conditional validation for expense "other" category** — Generate expense payloads with category "other" and empty description, verify rejection; generate with non-"other" categories and empty description, verify acceptance
    - **Property 27: API schema validation** — Generate payloads with missing required fields, wrong types, and extra fields, verify Zod schemas reject them all
    - **Validates: Requirements 3.6, 4.3, 5.3, 6.3, 7.2, 7.3, 9.2, 17.2, 17.4**

  - [ ]* 1.4 Write property tests for calculation helpers
    - **Property 1: Auto-calculated totals are multiplication of inputs** — Generate random pairs of positive numbers for quantity/price, verify totalCost = quantity × price and totalRevenue = quantity × price
    - **Property 3: Bird age calculation** — Generate random start dates and entry dates where entry >= start, verify birdAge = daysBetween(start, entry); generate entry < start, verify rejection
    - **Validates: Requirements 4.2, 5.2, 6.2, 2.4, 3.2, 15.3**

- [ ] 2. Deploy core AWS infrastructure with CDK
  - [x] 2.1 Implement the CDK app entry point and environment configuration
    - Create `infra/bin/poultry-farm-app.ts` with context-based env selection (`dev` | `prod`)
    - Define `envConfig` object with `frontendDomain`, `apiDomain`, `parentDomain`, `stackPrefix` per environment
    - Instantiate all stacks with environment-prefixed names
    - _Requirements: 17.6_

  - [x] 2.2 Implement the DynamoDB database stack
    - Create `infra/lib/database-stack.ts` defining the `PoultryFarmTable` with PK/SK composite primary key
    - Add GSI-1 (`GSI1PK`, `GSI1SK`) for user and invite code lookups
    - Add GSI-2 (`GSI2PK`, `GSI2SK`) for date-range queries
    - Export table name and ARN for use by other stacks
    - _Requirements: 17.3_

  - [ ]* 2.3 Write property test for DynamoDB key format consistency
    - **Property 20: DynamoDB key format consistency** — Generate random farm IDs, batch IDs, dates, and record IDs, build PK/SK values using the key-building helpers, verify all PKs start with "FARM#" and SKs match the documented patterns
    - **Validates: Requirements 17.3**

  - [x] 2.4 Implement the DNS and certificate stack
    - Create `infra/lib/dns-stack.ts` that looks up the existing `example.com` hosted zone
    - Provision per-environment ACM certificates with SAN covering both frontend and API subdomains
    - Use DNS validation with automatic CNAME record creation
    - Handle cross-region certificate provisioning (us-east-1 for CloudFront)
    - Export certificate ARNs and hosted zone for use by frontend and API stacks
    - _Requirements: 17.6_

  - [x] 2.5 Implement the Cognito auth stack
    - Create `infra/lib/auth-stack.ts` with Cognito User Pool (email-based signup, email verification required)
    - Configure App Client with environment-aware callback and logout URLs (include `localhost:5173` for dev)
    - Export User Pool ID, App Client ID, and User Pool ARN
    - _Requirements: 1.1, 1.2, 17.1_

  - [-] 2.6 Implement the API Gateway and Lambda stack
    - Create `infra/lib/api-stack.ts` with HTTP API, Cognito JWT authorizer
    - Define all Lambda functions per the Lambda Grouping table (farmOnboard, batchMgmt, dailyEntry, feedPurchase, birdSales, eggSales, expenses, vaccination, mortality, inventory, homeUse, dashboard, reports, teamMgmt)
    - Configure routes mapping each HTTP method + path to the correct Lambda
    - Set up API Gateway custom domain with ACM certificate and Route 53 alias records
    - Grant each Lambda read/write access to the DynamoDB table
    - Pass table name and environment config as Lambda environment variables
    - _Requirements: 17.1, 17.5, 17.6_

  - [ ] 2.7 Implement the frontend hosting stack
    - Create `infra/lib/frontend-stack.ts` with S3 bucket (private, OAI/OAC for CloudFront)
    - Configure CloudFront distribution with custom domain, ACM certificate, SPA error page routing (404 → index.html)
    - Create Route 53 A/AAAA alias records pointing to CloudFront
    - Set `viewerProtocolPolicy` to redirect HTTP to HTTPS
    - _Requirements: 17.6_

- [ ] 3. Checkpoint — Verify infrastructure deploys
  - Ensure `cdk synth --context env=dev` succeeds without errors. Ask the user if questions arise.

- [ ] 4. Implement authentication and farm onboarding (backend + frontend)
  - [ ] 4.1 Implement the `farmOnboard` Lambda handler
    - Handle `POST /farms`: validate input with Zod, create Farm record in DynamoDB with `PK=FARM#{farmId}, SK=META`, create User Profile record with role=owner, return farm details
    - Handle `GET /farms/me`: look up user's farm(s) via GSI-1 (`USER#{userId}`), return farm metadata
    - Extract userId from JWT claims, enforce auth
    - _Requirements: 1.5, 2.1, 2.2, 2.5, 1.14, 1.15_

  - [ ]* 4.2 Write property test for data provenance tracking
    - **Property 21: Data provenance tracking** — For any simulated Lambda event with a userId in JWT claims, verify that the created record's `createdBy` field matches the authenticated userId
    - **Validates: Requirements 19.13, 1.14**

  - [ ] 4.3 Implement the `batchMgmt` Lambda handler
    - Handle `POST /batches`: validate input, create Batch record with `PK=FARM#{farmId}, SK=BATCH#{batchId}`, calculate bird age if start date is in the past, return batch details
    - Handle `GET /batches`: query `PK=FARM#{farmId}, SK begins_with BATCH#`, return list of batches grouped by status (active/archived)
    - Handle `PUT /batches/{id}`: update batch status to "archived" (close batch), preserve all records
    - Handle `GET /batches/{id}/compare`: accept multiple batch IDs, query dashboard metrics for each, return side-by-side comparison
    - _Requirements: 2.3, 2.4, 2.6, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

  - [ ]* 4.4 Write property test for batch archival
    - **Property 19: Batch archival preserves records** — Create a batch with associated records, archive it, verify status is "archived" and all associated records remain queryable and unchanged
    - **Validates: Requirements 14.2**

  - [ ] 4.5 Implement frontend auth flow (Login, Signup, Verify, FarmChoice)
    - Create `AuthContext` provider wrapping Cognito SDK (signup, confirmSignUp, signIn, signOut, getSession, refreshToken)
    - Create `LoginPage` with email/password form, error display (generic message per Req 1.3)
    - Create `SignupPage` with email/password form, redirect to verify
    - Create `VerifyEmailPage` with verification code input
    - Create `FarmChoicePage` with "Create a New Farm" and "Join an Existing Farm" buttons
    - Implement session expiry detection and redirect to login (Req 1.13)
    - Implement routing logic: if user has farm → dashboard; if no farm → choice screen
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.13, 1.15_

  - [ ] 4.6 Implement frontend farm onboarding wizard and join flow
    - Create `FarmOnboardingWizard` component: step 1 = farm details (name, location, contact), step 2 = first batch setup (flock type, birds stocked, start date, initial investment, chick cost, target weight/laying age)
    - Handle past start date with "current day of batch" field (Req 2.4)
    - Create `JoinFarmPage` with invite code input, validation, error handling for invalid/expired codes
    - Handle invite link deep-linking: parse invite code from URL, skip choice screen (Req 1.8)
    - On successful onboarding, redirect to dashboard; on join, redirect to daily entry
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 1.6, 1.7, 1.8_

- [ ] 5. Checkpoint — Verify auth and onboarding flow
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Implement daily entry and transaction recording (backend)
  - [ ] 6.1 Implement the `dailyEntry` Lambda handler
    - Handle `POST /batches/{batchId}/daily`: validate input, calculate birdAge from batch startDate, upsert daily entry using `PK=FARM#{farmId}#BATCH#{batchId}, SK=DAILY#{date}`, populate GSI2 keys
    - Handle `GET /batches/{batchId}/daily`: query all daily entries for batch, return sparse array
    - Handle `GET /batches/{batchId}/daily/{date}`: get single entry by date
    - Enforce non-negative values for feedKg, waterL, mortalityCount; eggsCollected only for layer batches
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [ ]* 6.2 Write property test for daily entry upsert idempotence
    - **Property 8: Daily entry upsert idempotence** — For any batch and date, simulate two saves with different values, verify exactly one record exists for that date with the second save's values
    - **Validates: Requirements 3.8**

  - [ ] 6.3 Implement the `feedPurchase` Lambda handler
    - Handle `POST /batches/{batchId}/feed`: validate input, calculate `totalCost = quantityKg × unitPrice`, save with `SK=FEED#{date}#{recordId}`
    - Handle `GET /batches/{batchId}/feed`: query all feed purchases for batch
    - _Requirements: 4.1, 4.2, 4.3, 4.4_

  - [ ] 6.4 Implement the `birdSales` Lambda handler
    - Handle `POST /batches/{batchId}/bird-sales`: validate input, calculate `totalRevenue = quantitySold × pricePerBird`, compute current live bird count, include warning if overselling, save record
    - Handle `GET /batches/{batchId}/bird-sales`: query all bird sales for batch
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [ ]* 6.5 Write property test for bird sale oversell warning
    - **Property 23: Bird sale oversell warning** — Generate scenarios where quantitySold > liveBirdCount, verify response includes warning but record is persisted; generate scenarios where quantitySold <= liveBirdCount, verify no warning
    - **Validates: Requirements 5.4**

  - [ ] 6.6 Implement the `eggSales` Lambda handler
    - Handle `POST /batches/{batchId}/egg-sales`: validate input, verify batch flockType is "layer" (reject for broiler), calculate `totalRevenue = cratesSold × pricePerCrate`, save record
    - Handle `GET /batches/{batchId}/egg-sales`: query all egg sales for batch
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

  - [ ]* 6.7 Write property test for egg sales layer restriction
    - **Property 22: Egg sales restricted to layer batches** — Generate egg sale requests against broiler batches, verify rejection; generate against layer batches, verify acceptance
    - **Validates: Requirements 6.4**

  - [ ] 6.8 Implement the `expenses` Lambda handler
    - Handle `POST /batches/{batchId}/expenses`: validate input, enforce description required when category is "other", save record
    - Handle `GET /batches/{batchId}/expenses`: query all expenses for batch
    - _Requirements: 7.1, 7.2, 7.3_

  - [ ] 6.9 Implement the `vaccination` Lambda handler
    - Handle `POST /batches/{batchId}/vaccinations`: validate input (vaccineName non-empty), calculate birdAge, save record
    - Handle `GET /batches/{batchId}/vaccinations`: query all vaccinations for batch, sort by date descending
    - _Requirements: 8.1, 8.2, 8.3_

  - [ ]* 6.10 Write property test for vaccination sort order
    - **Property 18: Vaccination records sorted by date descending** — Generate a set of vaccination records with random dates, query them, verify the returned list is sorted by date descending
    - **Validates: Requirements 8.3**

  - [ ] 6.11 Implement the `mortality` Lambda handler
    - Handle `POST /batches/{batchId}/mortality`: validate input (numberDead positive integer), save record
    - Handle `GET /batches/{batchId}/mortality`: query all mortality details for batch
    - _Requirements: 9.1, 9.2, 9.3_

  - [ ] 6.12 Implement the `inventory` Lambda handler
    - Handle `POST /farms/inventory`: validate input, calculate running balance server-side (query previous entries for same item, sum quantityIn - quantityUsed), save record with runningBalance
    - Handle `GET /farms/inventory`: query all inventory items for farm, return with current balances
    - _Requirements: 10.1, 10.2, 10.3, 10.4_

  - [ ]* 6.13 Write property test for inventory running balance
    - **Property 9: Inventory running balance** — Generate a sequence of inventory entries for the same item with random quantityIn/quantityUsed values, verify running balance after each entry equals cumulative sum of (quantityIn - quantityUsed)
    - **Validates: Requirements 10.2**

  - [ ] 6.14 Implement the `homeUse` Lambda handler
    - Handle `POST /batches/{batchId}/home-use`: validate input, calculate marketValue from average selling price (query bird sales or egg sales for batch), require estimatedPrice if no prior sales exist, deduct from live bird count or egg inventory, save record
    - Handle `GET /batches/{batchId}/home-use`: query all home use records for batch
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.9_

  - [ ]* 6.15 Write property test for home use valuation and revenue exclusion
    - **Property 10: Home use valuation and revenue exclusion** — Generate bird sales with known prices and home use entries, verify marketValue = quantity × average selling price; verify total sales revenue excludes home use marketValue
    - **Validates: Requirements 11.4, 11.5**

- [ ] 7. Checkpoint — Verify all backend CRUD endpoints
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 8. Implement team management and invite system (backend)
  - [ ] 8.1 Implement the `teamMgmt` Lambda handler
    - Handle `POST /farms/invites`: Owner-only, generate 8-char alphanumeric invite code, save with `SK=INVITE#{code}`, set expiresAt to 7 days, populate GSI1 keys, return code and invite link
    - Handle `GET /farms/team`: Owner-only, query `PK=FARM#{farmId}, SK begins_with USER#`, return team member list
    - Handle `PUT /farms/team/{userId}`: Owner-only, update team member role (operator ↔ viewer), reject if target is owner
    - Handle `DELETE /farms/team/{userId}`: Owner-only, remove user profile record, reject if target is owner
    - Implement invite code redemption logic (called during join flow): look up code via GSI-1, validate not expired and not used, create user profile with assigned farm and role, mark code as used
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 19.11, 19.12, 19.13_

  - [ ]* 8.2 Write property tests for invite code lifecycle
    - **Property 12: Invite code lifecycle** — Generate invite codes with various creation times, verify valid only when not used AND not expired; simulate redemption, verify subsequent attempts fail
    - **Property 13: Invite code redemption assigns correct farm and role** — Generate invite codes with random farm IDs and roles, redeem them, verify user profile has matching farmId and role
    - **Validates: Requirements 19.5, 19.6, 1.6**

  - [ ]* 8.3 Write property tests for team management operations
    - **Property 15: Owner self-protection** — Simulate remove/role-change operations targeting the farm owner, verify all are rejected with error
    - **Property 16: Team member removal revokes access** — Remove a team member, simulate subsequent API requests, verify authorization rejection
    - **Validates: Requirements 19.9, 19.10, 19.12**

  - [ ]* 8.4 Write property tests for access control and data isolation
    - **Property 4: Role-based access control** — Generate requests from users with each role (owner, operator, viewer) against each endpoint category, verify access granted/denied matches the role matrix
    - **Property 5: Farm-level data isolation** — Generate queries from a user of farm A, verify no records from farm B are returned; verify all returned PKs contain farm A's ID
    - **Validates: Requirements 1.9, 1.10, 1.11, 1.12, 17.5, 19.11**

- [ ] 9. Checkpoint — Verify team management and access control
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Implement dashboard and reports (backend)
  - [ ] 10.1 Implement the `dashboard` Lambda handler
    - Handle `GET /batches/{batchId}/dashboard`: query all records for the batch (daily entries, feed purchases, bird sales, egg sales, expenses, mortality details, home use, vaccinations)
    - Compute core metrics: liveBirdCount, totalMortality, mortalityRate, totalFeedKg, totalWaterL, totalBirdsSold, remainingStock, totalSalesRevenue, totalFeedCost, totalOtherExpenses, totalCosts, profitOrLoss, homeUseMarketValue
    - Compute financial metrics: totalInvestment, ROI, costPerBird, revenuePerBirdSold, profitPerBirdSold (handle division-by-zero with null/N/A)
    - Compute broiler KPIs (if broiler): FCR, daysRemaining, projectedRevenue, retailWholesaleMix, costBreakdown
    - Compute layer KPIs (if layer): eggProductionRate, eggsPerBirdPerDay, eggRevenueFeedCostRatio, cratesPerDayAvg
    - Compute profitAllocation: 50/30/20 split of profit
    - Build trend data arrays: dailyFeed, mortalityTrend, revenueVsExpenses, cumulativeProfitLoss, eggProduction (layers)
    - Build alerts array: mortality rate > 5% (7-day rolling), egg production < 80%, vaccination due within 3 days, broiler batch within 7 days of 56-day end
    - _Requirements: 12.1–12.16, 18.1–18.4_

  - [ ]* 10.2 Write property tests for dashboard metric calculations
    - **Property 6: Dashboard core metric calculations** — Generate random birdsStocked, mortality sums, sales sums, home use sums, feed costs, expenses, verify liveBirdCount = B - M, mortalityRate = (M/B)×100, remainingStock = (B-M) - S - H, totalCosts = FC + OE, profitOrLoss = SR - (FC + OE)
    - **Property 7: Profit allocation split** — Generate random profit values >= 0, verify reinvestment = P×0.50, emergencyReserve = P×0.30, parentsSalary = P×0.20, and sum = P
    - **Property 24: Sparse data calculation robustness** — Generate daily entries on non-contiguous days, verify dashboard sums only available entries without errors
    - **Property 25: Broiler FCR calculation** — Generate random totalFeed, survivingBirds, targetWeight, verify FCR = F/(SB×W); verify null when SB=0 or W=0
    - **Property 26: Layer egg production rate calculation** — Generate random eggsCollected, liveBirds, daysWithEntries, verify rate = (E/(LB×D))×100; verify null when LB=0 or D=0
    - **Validates: Requirements 12.2–12.6, 12.8, 12.9, 12.10, 15.4**

  - [ ]* 10.3 Write property test for alert condition triggers
    - **Property 14: Alert condition triggers** — Generate batch data with various mortality rates, egg production rates, vaccination schedules, and batch ages, verify alerts list contains exactly the expected alerts based on threshold conditions
    - **Validates: Requirements 12.13, 18.1, 18.2, 18.3, 18.4**

  - [ ] 10.4 Implement the `reports` Lambda handler
    - Handle `GET /batches/{batchId}/report`: return full batch summary (same metrics as dashboard for the complete batch lifecycle)
    - Handle `GET /farms/monthly-report`: accept month/year query params, query records via GSI-2 date range, compute monthly totals for feed, water, mortality, sales, eggs, revenue, costs, profit/loss
    - Return "no records found" message when no data exists for the selected period
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6_

  - [ ]* 10.5 Write property test for monthly report date filtering
    - **Property 11: Monthly report date filtering** — Generate records with dates spanning multiple months, request a report for a specific month, verify totals include only records from that month
    - **Validates: Requirements 13.2**

- [ ] 11. Checkpoint — Verify dashboard and reports
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Implement frontend data entry forms
  - [ ] 12.1 Set up frontend app shell, routing, and contexts
    - Create `App.tsx` with React Router, `AuthContext`, `FarmContext`, `BatchContext` providers
    - Create `BottomNav` component with three tabs: Daily Entry (📝), Dashboard (📊), Menu (☰)
    - Create `AppShell` layout component with bottom nav, page header, and content area
    - Create API client module (`src/api/client.ts`) using `import.meta.env.VITE_API_BASE_URL` as base URL, with JWT token injection from AuthContext
    - Create `.env.development` and `.env.production` files with `VITE_API_BASE_URL`
    - Set up route guards: redirect unauthenticated users to login, redirect users without farm to choice screen
    - _Requirements: 16.4, 1.2, 1.13, 1.15_

  - [ ] 12.2 Implement the Daily Entry form with Calendar Strip
    - Create `DailyEntryForm` component with date picker (default today), auto-calculated bird age display, fields for feedKg, waterL, mortalityCount (default 0), eggsCollected (layers only), notes
    - Create `CalendarStrip` component showing last 14 days, color-coded green (entry exists) or red/orange (no entry)
    - Implement tap-on-day to open form pre-filled for that date
    - Implement upsert behavior: load existing entry for editing if one exists for the selected date
    - Use numeric input types for number fields, validate non-negative values client-side
    - Display success confirmation on save
    - Keep Save button visible without scrolling on screens >= 568px tall
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 15.1, 15.2, 15.3, 16.5, 16.6_

  - [ ] 12.3 Implement transaction entry forms (Feed, Bird Sales, Egg Sales, Expenses)
    - Create `FeedPurchaseForm` with fields: date, feedType, quantityKg, unitPrice, supplier, notes; auto-calculate and display totalCost
    - Create `BirdSalesForm` with fields: date, buyerName, quantitySold, pricePerBird, paymentMethod dropdown, notes; auto-calculate and display totalRevenue; show warning if overselling
    - Create `EggSalesForm` with fields: date, buyerName, cratesSold, pricePerCrate, paymentMethod dropdown, notes; auto-calculate and display totalRevenue; only accessible with active layer batch
    - Create `ExpenseForm` with fields: date, category dropdown, description (required if "other"), amount, notes
    - All forms: validate positive numbers, display success confirmation, use numeric keyboards
    - _Requirements: 4.1–4.4, 5.1–5.4, 6.1–6.4, 7.1–7.3_

  - [ ] 12.4 Implement health and inventory forms (Vaccination, Mortality, Inventory, Home Use)
    - Create `VaccinationForm` with fields: date, vaccineName, method dropdown, dosage, auto-calculated birdAge, notes; display past vaccination records list sorted by date descending
    - Create `MortalityDetailForm` with fields: date, numberDead, suspectedCause dropdown, actionTaken, notes; accessible standalone and as quick link from daily entry when mortality > 0
    - Create `InventoryForm` with fields: date, itemName, quantityIn, quantityUsed, unit dropdown, notes; display inventory items list with running balances; show warning for negative balance
    - Create `HomeUseForm` with fields: date, type (bird/eggs), quantity, reason dropdown, estimatedPrice (shown when no prior sales), notes; accessible from menu and as quick action from daily entry
    - _Requirements: 8.1–8.3, 9.1–9.3, 10.1–10.4, 11.1–11.10_

  - [ ] 12.5 Implement the Menu page with role-filtered actions
    - Create `MenuPage` listing all actions: Feed Purchase, Bird Sales, Egg Sales, Expenses, Vaccination, Mortality, Inventory, Home Use, Reports, Batches, Team (Owner only), Settings
    - Filter menu items by user role (hide Team for non-owners, hide data entry for viewers)
    - _Requirements: 1.9, 1.10, 1.11, 16.4_

- [ ] 13. Implement frontend dashboard, reports, and team management
  - [ ] 13.1 Implement the Dashboard page
    - Create `DashboardPage` with `BatchSelectorDropdown` for switching between active batches
    - Create `MetricCard` component for displaying individual metrics with label, value, and optional unit
    - Render core metric cards: live bird count, mortality (count + rate %), feed used, water used, birds sold, remaining stock, sales revenue, feed cost, other expenses, total costs, profit/loss, home use market value
    - Render financial metric cards: total investment, ROI %, cost per bird, revenue per bird sold, profit per bird sold; display "N/A" when division by zero
    - Conditionally render broiler KPIs (FCR, days remaining, projected revenue, retail/wholesale mix, cost breakdown) or layer KPIs (egg production rate, eggs/bird/day, egg revenue vs feed cost ratio, crates/day avg)
    - Create `ProfitAllocationViz` component showing 50/30/20 split visualization
    - Create `HomeUseSummaryCard` showing total items withdrawn, total market value, "potential revenue if sold" text
    - _Requirements: 12.1–12.10, 12.14, 12.15, 12.16, 11.7_

  - [ ] 13.2 Implement dashboard charts and alerts
    - Create `ChartPanel` component using Recharts for: daily feed consumption line chart, mortality trend bar chart, revenue vs expenses over time, cumulative profit/loss line chart, egg production trend (layers only)
    - Create `AlertBanner` component displaying alerts: mortality rate > 5%, egg production < 80%, vaccination due within 3 days, broiler batch nearing 56-day end
    - Style alerts as prominent banners at the top of the dashboard
    - _Requirements: 12.11, 12.12, 12.13, 18.1, 18.2, 18.3, 18.4_

  - [ ] 13.3 Implement Reports and Batch Management pages
    - Create `ReportsPage` with monthly summary report (filterable by month/year) and batch summary report (select a batch)
    - Display "no records found" message when no data exists for selected period
    - Implement printable/PDF-friendly view for report download
    - Create `BatchListPage` showing active and archived batches, "New Batch" action, batch comparison view for side-by-side metrics
    - Archived batches open in read-only batch summary report mode
    - _Requirements: 13.1–13.6, 14.1–14.6, 11.8_

  - [ ] 13.4 Implement Team Management page
    - Create `TeamManagementPage` (Owner only) showing team member list with name, email, role, join date
    - Create `InviteModal` with role selection (Operator/Viewer), generate invite code, display code and shareable link with copy-to-clipboard and native share sheet options
    - Implement role change (operator ↔ viewer) and member removal with confirmation
    - Prevent owner self-removal or role change
    - _Requirements: 19.1–19.11_

- [ ] 14. Implement PWA and mobile-first optimizations
  - [ ] 14.1 Configure PWA manifest and service worker
    - Create `public/manifest.json` with app name "Poultry Farm Tracker", icons (192×192, 512×512), theme color, background color, display "standalone", start_url "/"
    - Create `src/service-worker.ts` that caches app shell (HTML, CSS, JS, icons) for offline loading
    - Register service worker in `main.tsx`
    - Add meta tags: `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `theme-color`
    - _Requirements: 16.7, 16.8, 16.9, 16.10_

  - [ ] 14.2 Apply mobile-first UI constraints
    - Ensure all touch targets are at least 44×44 CSS pixels
    - Use single-column layout for all forms on screens < 768px
    - Use `inputMode="decimal"` or `type="number"` for numeric fields to trigger numeric keyboards
    - Optimize bundle size and lazy-load routes for 3G performance (target < 3s load for daily entry)
    - _Requirements: 16.1, 16.2, 16.3, 16.5_

- [ ] 15. Final checkpoint — End-to-end verification
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate the 27 universal correctness properties from the design document
- Unit tests validate specific examples and edge cases
- The design uses TypeScript throughout: CDK infrastructure, Lambda handlers, and React frontend
- All Lambda handlers share common utilities from `infra/lambda/shared/` for consistency
- Dashboard calculations are implemented as pure functions in both backend (Lambda) and frontend (for display), with the backend being the source of truth
