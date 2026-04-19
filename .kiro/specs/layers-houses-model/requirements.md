# Layers/Houses Model — Requirements

## Context

The app currently uses a single `Batch` entity for both broilers and layers. This works well for broilers (discrete 5-8 week cycles) but is wrong for layers (continuous multi-year operations where birds are added over time and eggs are collected from mixed-age flocks at the house/pen level).

This spec introduces a clean separation: **broilers keep the Batch model, layers use a new House model**. No migration, no backwards compatibility — this is still a POC with no live users. The existing layer batch code paths, routes, and data are discarded.

## Design Decisions (locked before spec begins)

- **Clean slate**: Existing DynamoDB table will be wiped and redeployed. No migration Lambda.
- **No compatibility shim**: `/batches/*` routes handle broilers only. New `/houses/*` routes handle layers. No branching on `flockType` inside a single Lambda.
- **Separate Lambdas**: Broiler batch management and layer house management are implemented as separate Lambdas with separate route handlers.
- **Default house**: Every farm gets an auto-created default House named "Main House" on farm creation. `isDefault: true` flag on the House record. UI pre-selects it.
- **Dedicated GSI-3**: New GSI for house-scoped queries. `GSI3PK: HOUSE#{houseId}`, `GSI3SK: {recordType}#{date}`.
- **Phase 1 scope locked**: Includes weighted average flock age. Pre-bakes molting/lighting fields into schema even if UI doesn't expose them yet.

## User Roles (unchanged)

- **Owner**: Full access. Can create houses, add birds, manage team.
- **Operator**: Can log daily entries, record sales/expenses, add birds. Cannot create/archive houses.
- **Viewer**: Read-only access to dashboards and reports.

## Functional Requirements

### R1: House Entity (new)

**User Story**: As a layer farmer, I want to track my operations at the house/pen level so that eggs, feed, and daily observations reflect the physical reality of my flock.

**Acceptance Criteria**:
1. WHEN a new farm is created THEN the system SHALL auto-create a default `House` record with `name: "Main House"`, `isDefault: true`, and `startDate` equal to the farm creation date.
2. WHEN an owner creates an additional house THEN the system SHALL accept: name (required), description/location (optional), startDate (required), notes (optional).
3. WHEN listing houses for a farm THEN the system SHALL return active and archived houses separately, with the default house flagged.
4. WHEN an owner archives a house THEN the system SHALL set `status: archived` without deleting data. Archived houses remain readable for historical reports.
5. WHEN a house record is stored THEN the schema SHALL include fields for future phases (pre-baked, nullable): `isMolting`, `moltStartDate`, `moltEndDate`, `lightingHoursTarget`. UI does not expose these in Phase 1.
6. The default house for a farm cannot be deleted or archived while any other house exists without first designating another house as default.

### R2: Bird Addition Records (new)

**User Story**: As a layer farmer, I want to record when I add birds to a house (initial stocking, replacements, top-ups) so that the system knows my current flock size and age composition.

**Acceptance Criteria**:
1. WHEN an owner or operator adds birds to a house THEN the system SHALL accept: houseId (required), date (required), quantity (required, positive integer), costPerBird (required, non-negative), totalCost (required, non-negative), supplier (optional), ageAtPlacementWeeks (required, non-negative integer), notes (optional).
2. WHEN a bird addition is recorded THEN the system SHALL compute and store the derived `totalCost` if not provided (`quantity * costPerBird`) and validate that provided `totalCost` matches `quantity * costPerBird` within rounding tolerance.
3. WHEN listing additions for a house THEN the system SHALL return them sorted by date descending.
4. WHEN an owner deletes a bird addition (within 24 hours of creation only, for correcting mistakes) THEN the system SHALL remove the record and adjust the house's derived bird count.

### R3: Layer Daily Entry (new, replaces layer batch daily entry)

**User Story**: As a layer farmer, I want to log daily eggs, feed, water, and mortality at the house level so that I capture operations accurately without artificial batch boundaries.

**Acceptance Criteria**:
1. WHEN an owner or operator submits a daily entry for a house THEN the system SHALL accept: houseId (required), date (required, YYYY-MM-DD), eggsCollected (required, non-negative integer), eggsBroken (optional, non-negative integer, default 0), feedKg (optional, non-negative number), waterL (optional, non-negative number), mortalityCount (optional, non-negative integer, default 0), notes (optional).
2. WHEN retrieving a daily entry THEN the system SHALL return the derived `liveBirdCountAtDate` (computed from additions − mortality to date) and `eggProductionRate` (eggsCollected / liveBirdCountAtDate × 100).
3. WHEN a daily entry is re-submitted for the same houseId + date THEN the system SHALL upsert (overwrite) the record.
4. WHEN a daily entry is queried for a date range THEN the system SHALL return entries sorted by date ascending.
5. Feed and water are optional to support "basic mode" users who only want to log eggs and mortality.

### R4: Layer-Specific Sales (scope under layer houses)

**User Story**: As a layer farmer, I want egg sales and spent-hen sales linked to the house the birds/eggs came from.

**Acceptance Criteria**:
1. WHEN recording an egg sale THEN the system SHALL accept: houseId (required), date, buyerName, cratesSold, pricePerCrate, paymentMethod, notes.
2. WHEN recording a bird sale (spent layer cull) from a house THEN the system SHALL accept: houseId (required), date, buyerName, quantitySold, pricePerBird, paymentMethod, reason (cull/end-of-cycle/other), notes.
3. WHEN bird sales are recorded against a house THEN the system SHALL reduce the house's derived live bird count accordingly.

### R5: Layer Feed Purchases and Expenses

**User Story**: As a layer farmer, I want feed purchases and other expenses tracked against the house they relate to.

**Acceptance Criteria**:
1. WHEN recording a feed purchase for a house THEN the system SHALL accept the existing feed purchase fields plus `houseId` as the owning entity (not batchId).
2. WHEN recording an expense for a house THEN the system SHALL accept the existing expense fields plus `houseId`.
3. Future Phase 4 may split feed into Purchase (farm-level) + Allocation (house-level). Phase 1 ties feed purchases directly to a house for simplicity.

### R6: Layer Vaccinations and Mortality Detail

**User Story**: As a layer farmer, I want to track vaccinations and detailed mortality events at the house level.

**Acceptance Criteria**:
1. WHEN recording a vaccination for a house THEN the system SHALL accept houseId and the existing vaccination fields (vaccineName, method, dosage, date, notes).
2. WHEN recording a mortality detail THEN the system SHALL accept houseId, date, numberDead, suspectedCause, actionTaken, notes.
3. Age-triggered vaccination reminders are deferred to Phase 3.

### R7: Layer Home Use

**User Story**: As a layer farmer, I want to record birds or eggs taken for home use at the house level.

**Acceptance Criteria**:
1. WHEN recording home use THEN the system SHALL accept houseId, date, type (bird/eggs), quantity, reason, estimatedPrice, notes.
2. Home use of birds reduces the house's derived live bird count.

### R8: House Dashboard (new)

**User Story**: As a layer farmer, I want a dashboard for each house that shows me how my flock is performing.

**Acceptance Criteria**:
1. WHEN viewing a house dashboard THEN the system SHALL display:
   - Live bird count (derived: sum of additions − mortality − sold − home use)
   - Weighted average flock age in weeks (derived from bird additions)
   - Total eggs collected (today, this week, this month, all-time)
   - Total feed consumed (same periods)
   - Total revenue (egg sales + spent hen sales)
   - Total costs (bird purchases + feed + other expenses)
   - Net profit/loss
   - Mortality count and rate
2. WHEN the dashboard loads THEN weighted average flock age SHALL be computed as: `Σ(birds_i × age_i) / Σ(birds_i)` across all bird additions, where `age_i` is the current age in weeks based on `date + ageAtPlacementWeeks`.
3. Hen-day production rate, egg production trend charts, and cohort breakdown drill-down are deferred to Phase 2.

### R9: Farm Dashboard Aggregation (updated)

**User Story**: As a farm owner, I want the farm-wide dashboard to aggregate across both broiler batches AND layer houses.

**Acceptance Criteria**:
1. WHEN viewing the farm dashboard THEN the system SHALL aggregate:
   - Total live birds = sum of live birds across active batches + active houses
   - Total revenue = sum of all sales (bird + egg) across batches and houses
   - Total costs = sum of all costs across batches and houses
   - Total profit/loss = revenue − costs
2. WHEN drill-down is requested THEN the system SHALL offer a breakdown by entity type (broiler batches vs layer houses).

### R10: Frontend Navigation

**User Story**: As a user, I want the app navigation to clearly distinguish broiler and layer operations.

**Acceptance Criteria**:
1. WHEN viewing the app menu THEN the system SHALL show "Batches" (for broilers) and "Houses" (for layers) as separate entries.
2. WHEN a daily entry is needed THEN the user SHALL choose a target batch (broiler) or house (layer) before logging. If a default/single option exists, it SHALL be pre-selected.
3. Existing broiler forms (Bird Sales, Feed Purchase, Expense, etc.) continue to target a batch. New layer forms target a house.
4. The Egg Sales form SHALL target a house. The existing `batches.some((b) => b.flockType === 'layer')` logic is removed.

## Non-Functional Requirements

### NFR1: Schema Pre-baking
Fields reserved for future phases (molting, lighting, etc.) SHALL be included in the Phase 1 DynamoDB schema and validation types as nullable/optional. UI exposure is phased separately.

### NFR2: Test Coverage
Each new Lambda (house-mgmt, bird-addition, layer-daily-entry) SHALL have unit tests for valid/invalid inputs and integration tests for the primary access patterns. Coverage targets match existing Lambdas.

### NFR3: Clean Deploy
Before deploying, the existing DynamoDB table SHALL be destroyed (via `cdk destroy` on the DatabaseStack or manual deletion) and recreated fresh. No migration scripts are written or run.

### NFR4: Code Separation
Broiler-specific logic (batch, batch daily entry, batch sales) SHALL NOT contain layer branching. Layer-specific Lambdas SHALL NOT reference batch entities.

## Out of Scope (deferred to later phases)

- **Phase 2**: Hen-day production rate KPI, egg production trend charts, age cohort breakdown drill-down, flock age distribution view.
- **Phase 3**: Molting support UI (flag is pre-baked in schema), lighting program tracking, age-triggered vaccination reminders.
- **Phase 4**: Feed purchase/allocation split, optional `houseId` on broiler batches for house-grouping analytics, unified `FlockEvent` type, biosecurity records, water additives.
