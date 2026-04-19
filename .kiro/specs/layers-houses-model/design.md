# Layers/Houses Model — Design

## Overview

This design introduces separate operational models for broilers (Batch) and layers (House), each with its own set of Lambdas, API routes, and DynamoDB keys. No backwards compatibility with the existing layer batch implementation is preserved.

## Architecture Principles

1. **Clean slate**: Existing DynamoDB table is wiped before first deploy of this change.
2. **Separation of concerns**: Broiler and layer logic live in separate Lambdas. No `if (flockType === 'layer')` branching.
3. **Default-first UX**: Default House auto-created on farm creation; single-house farmers never interact with house management.
4. **Pre-baked schema**: Fields for future phases are added to the schema now (null by default) to avoid table migrations later.
5. **New GSI for house queries**: GSI-3 scoped to `HOUSE#{houseId}` to avoid compound keys or scatter-gather queries.

## Entity Model

### Existing (Broiler) — unchanged
- Farm
- User Profile
- Invite Code
- Batch (broiler only going forward — `flockType` field retained but always `'broiler'`)
- Batch Daily Entry
- Batch Feed Purchase
- Batch Bird Sale
- Batch Expense
- Batch Vaccination
- Batch Mortality Detail
- Batch Home Use

### New (Layer)
- **House**: operational unit for layers
- **Bird Addition**: placement record against a house
- **House Daily Entry**: eggs, feed, water, mortality per house per day
- **House Egg Sale**: egg sales from a house
- **House Bird Sale**: spent hen culling from a house
- **House Feed Purchase**: feed purchased for a house
- **House Expense**: other expenses for a house
- **House Vaccination**: vaccination events for a house
- **House Mortality Detail**: detailed mortality incidents for a house
- **House Home Use**: birds or eggs taken for home from a house

## DynamoDB Single-Table Design

### Key Structure
- **Primary Key**: `PK`, `SK`
- **GSI-1**: `GSI1PK`, `GSI1SK` — user lookups and invite codes (unchanged)
- **GSI-2**: `GSI2PK`, `GSI2SK` — farm-wide date-range queries (unchanged)
- **GSI-3 (new)**: `GSI3PK`, `GSI3SK` — house-scoped queries

### Entity Key Patterns (Broiler — existing, retained)

| Entity | PK | SK | GSI1PK/SK | GSI2PK/SK | GSI3PK/SK |
|---|---|---|---|---|---|
| Farm | `FARM#{farmId}` | `META` | — | — | — |
| User Profile | `FARM#{farmId}` | `USER#{userId}` | `USER#{userId}` / `FARM#{farmId}` | — | — |
| Invite Code | `FARM#{farmId}` | `INVITE#{code}` | `INVITE#{code}` / `FARM#{farmId}` | — | — |
| Batch | `FARM#{farmId}` | `BATCH#{batchId}` | — | — | — |
| Batch Daily Entry | `FARM#{farmId}#BATCH#{batchId}` | `DAILY#{date}` | — | `FARM#{farmId}` / `DAILY#{date}` | — |
| Batch Feed Purchase | `FARM#{farmId}#BATCH#{batchId}` | `FEED#{date}#{recordId}` | — | `FARM#{farmId}` / `FEED#{date}#{recordId}` | — |
| Batch Bird Sale | `FARM#{farmId}#BATCH#{batchId}` | `BIRDSALE#{date}#{recordId}` | — | `FARM#{farmId}` / `BIRDSALE#{date}#{recordId}` | — |
| Batch Expense | `FARM#{farmId}#BATCH#{batchId}` | `EXPENSE#{date}#{recordId}` | — | `FARM#{farmId}` / `EXPENSE#{date}#{recordId}` | — |
| Batch Vaccination | `FARM#{farmId}#BATCH#{batchId}` | `VAC#{date}#{recordId}` | — | `FARM#{farmId}` / `VAC#{date}#{recordId}` | — |
| Batch Mortality Detail | `FARM#{farmId}#BATCH#{batchId}` | `MORT#{date}#{recordId}` | — | `FARM#{farmId}` / `MORT#{date}#{recordId}` | — |
| Batch Home Use | `FARM#{farmId}#BATCH#{batchId}` | `HOMEUSE#{date}#{recordId}` | — | `FARM#{farmId}` / `HOMEUSE#{date}#{recordId}` | — |

### Entity Key Patterns (Layer — new)

| Entity | PK | SK | GSI2PK/SK | GSI3PK/SK |
|---|---|---|---|---|
| House | `FARM#{farmId}` | `HOUSE#{houseId}` | — | — |
| Bird Addition | `FARM#{farmId}#HOUSE#{houseId}` | `BIRDADD#{date}#{recordId}` | `FARM#{farmId}` / `BIRDADD#{date}#{recordId}` | `HOUSE#{houseId}` / `BIRDADD#{date}#{recordId}` |
| House Daily Entry | `FARM#{farmId}#HOUSE#{houseId}` | `DAILY#{date}` | `FARM#{farmId}` / `HDAILY#{date}` | `HOUSE#{houseId}` / `DAILY#{date}` |
| House Egg Sale | `FARM#{farmId}#HOUSE#{houseId}` | `EGGSALE#{date}#{recordId}` | `FARM#{farmId}` / `HEGGSALE#{date}#{recordId}` | `HOUSE#{houseId}` / `EGGSALE#{date}#{recordId}` |
| House Bird Sale | `FARM#{farmId}#HOUSE#{houseId}` | `BIRDSALE#{date}#{recordId}` | `FARM#{farmId}` / `HBIRDSALE#{date}#{recordId}` | `HOUSE#{houseId}` / `BIRDSALE#{date}#{recordId}` |
| House Feed Purchase | `FARM#{farmId}#HOUSE#{houseId}` | `FEED#{date}#{recordId}` | `FARM#{farmId}` / `HFEED#{date}#{recordId}` | `HOUSE#{houseId}` / `FEED#{date}#{recordId}` |
| House Expense | `FARM#{farmId}#HOUSE#{houseId}` | `EXPENSE#{date}#{recordId}` | `FARM#{farmId}` / `HEXPENSE#{date}#{recordId}` | `HOUSE#{houseId}` / `EXPENSE#{date}#{recordId}` |
| House Vaccination | `FARM#{farmId}#HOUSE#{houseId}` | `VAC#{date}#{recordId}` | `FARM#{farmId}` / `HVAC#{date}#{recordId}` | `HOUSE#{houseId}` / `VAC#{date}#{recordId}` |
| House Mortality Detail | `FARM#{farmId}#HOUSE#{houseId}` | `MORT#{date}#{recordId}` | `FARM#{farmId}` / `HMORT#{date}#{recordId}` | `HOUSE#{houseId}` / `MORT#{date}#{recordId}` |
| House Home Use | `FARM#{farmId}#HOUSE#{houseId}` | `HOMEUSE#{date}#{recordId}` | `FARM#{farmId}` / `HHOMEUSE#{date}#{recordId}` | `HOUSE#{houseId}` / `HOMEUSE#{date}#{recordId}` |

**Note on GSI-2 SK prefixes**: Layer records use an `H` prefix (e.g., `HDAILY`, `HEGGSALE`) on GSI-2 sort keys to distinguish them from batch records when doing farm-wide queries without scatter-gather. This lets the farm dashboard query all batch daily entries OR all house daily entries separately via a single `begins_with` query.

### Access Patterns

| Access Pattern | Operation | Key Condition |
|---|---|---|
| List houses for farm | Query | PK=`FARM#{farmId}`, SK begins_with `HOUSE#` |
| Get house details | GetItem | PK=`FARM#{farmId}`, SK=`HOUSE#{houseId}` |
| List all records for a house | Query | PK=`FARM#{farmId}#HOUSE#{houseId}` |
| Get bird additions for a house | Query | PK=`FARM#{farmId}#HOUSE#{houseId}`, SK begins_with `BIRDADD#` |
| Get daily entries for a house | Query | PK=`FARM#{farmId}#HOUSE#{houseId}`, SK begins_with `DAILY#` |
| Get a specific daily entry | GetItem | PK=`FARM#{farmId}#HOUSE#{houseId}`, SK=`DAILY#{date}` |
| Farm-wide house daily entries across date range | Query on GSI-2 | GSI2PK=`FARM#{farmId}`, GSI2SK between `HDAILY#{start}` and `HDAILY#{end}` |
| Farm-wide batch daily entries across date range | Query on GSI-2 | GSI2PK=`FARM#{farmId}`, GSI2SK between `DAILY#{start}` and `DAILY#{end}` |
| House-specific cross-type daily+sales in date range | Query on GSI-3 | GSI3PK=`HOUSE#{houseId}`, filter by GSI3SK prefix |

### House Entity Schema

```typescript
{
  PK: `FARM#{farmId}`,
  SK: `HOUSE#{houseId}`,
  houseId: string,
  farmId: string,
  name: string,                    // e.g. "Main House", "House A"
  description: string | null,       // optional location or notes
  startDate: string,                // YYYY-MM-DD
  isDefault: boolean,               // true for the auto-created house
  status: 'active' | 'archived',
  // Phase 3 fields, pre-baked (null by default, not exposed in UI yet)
  isMolting: boolean | null,        // defaults to false
  moltStartDate: string | null,
  moltEndDate: string | null,
  lightingHoursTarget: number | null,  // e.g. 16.0 hours/day
  notes: string | null,
  createdAt: string,
  createdBy: string,
}
```

### Bird Addition Entity Schema

```typescript
{
  PK: `FARM#{farmId}#HOUSE#{houseId}`,
  SK: `BIRDADD#{date}#{recordId}`,
  GSI2PK: `FARM#{farmId}`,
  GSI2SK: `BIRDADD#{date}#{recordId}`,
  GSI3PK: `HOUSE#{houseId}`,
  GSI3SK: `BIRDADD#{date}#{recordId}`,
  recordId: string,
  houseId: string,
  farmId: string,
  date: string,                     // YYYY-MM-DD placement date
  quantity: number,                 // positive integer
  costPerBird: number,              // non-negative
  totalCost: number,                // quantity × costPerBird (validated on write)
  supplier: string | null,
  ageAtPlacementWeeks: number,      // non-negative integer
  notes: string | null,
  createdAt: string,
  createdBy: string,
}
```

### House Daily Entry Schema

```typescript
{
  PK: `FARM#{farmId}#HOUSE#{houseId}`,
  SK: `DAILY#{date}`,
  GSI2PK: `FARM#{farmId}`,
  GSI2SK: `HDAILY#{date}`,
  GSI3PK: `HOUSE#{houseId}`,
  GSI3SK: `DAILY#{date}`,
  houseId: string,
  farmId: string,
  date: string,                     // YYYY-MM-DD
  eggsCollected: number,            // non-negative integer, required
  eggsBroken: number,               // non-negative integer, default 0
  feedKg: number | null,            // optional
  waterL: number | null,            // optional
  mortalityCount: number,           // non-negative integer, default 0
  lightingHours: number | null,     // Phase 3 field, pre-baked
  notes: string | null,
  createdBy: string,
  updatedAt: string,
}
```

(Other house-scoped record schemas follow the same pattern as their batch-scoped counterparts, substituting `houseId` for `batchId` and using the key patterns above.)

## API Routes

### New routes (layer houses)

| Method | Path | Lambda | Purpose |
|---|---|---|---|
| POST | `/houses` | house-mgmt | Create a new house (owner only) |
| GET | `/houses` | house-mgmt | List houses for the farm |
| GET | `/houses/{houseId}` | house-mgmt | Get house details |
| PUT | `/houses/{houseId}` | house-mgmt | Update house metadata (owner only) |
| DELETE | `/houses/{houseId}` | house-mgmt | Archive a house (owner only) |
| POST | `/houses/{houseId}/bird-additions` | bird-addition | Record a bird addition |
| GET | `/houses/{houseId}/bird-additions` | bird-addition | List bird additions for a house |
| DELETE | `/houses/{houseId}/bird-additions/{recordId}` | bird-addition | Delete an addition (within 24h, owner only) |
| POST | `/houses/{houseId}/daily` | house-daily-entry | Create/update daily entry |
| GET | `/houses/{houseId}/daily` | house-daily-entry | List daily entries |
| GET | `/houses/{houseId}/daily/{date}` | house-daily-entry | Get daily entry for a date |
| POST | `/houses/{houseId}/egg-sales` | house-egg-sales | Record egg sale |
| GET | `/houses/{houseId}/egg-sales` | house-egg-sales | List egg sales |
| POST | `/houses/{houseId}/bird-sales` | house-bird-sales | Record spent-hen sale |
| GET | `/houses/{houseId}/bird-sales` | house-bird-sales | List bird sales |
| POST | `/houses/{houseId}/feed` | house-feed-purchase | Record feed purchase |
| GET | `/houses/{houseId}/feed` | house-feed-purchase | List feed purchases |
| POST | `/houses/{houseId}/expenses` | house-expenses | Record expense |
| GET | `/houses/{houseId}/expenses` | house-expenses | List expenses |
| POST | `/houses/{houseId}/vaccinations` | house-vaccination | Record vaccination |
| GET | `/houses/{houseId}/vaccinations` | house-vaccination | List vaccinations |
| POST | `/houses/{houseId}/mortality` | house-mortality | Record mortality detail |
| GET | `/houses/{houseId}/mortality` | house-mortality | List mortality details |
| POST | `/houses/{houseId}/home-use` | house-home-use | Record home use |
| GET | `/houses/{houseId}/home-use` | house-home-use | List home use |
| GET | `/houses/{houseId}/dashboard` | dashboard (extended) | House dashboard data |

### Removed routes (old layer batch behavior)

The following routes previously worked for layer batches and will no longer support `flockType: layer`:
- `/batches/*` — now broiler-only. Creating a layer batch via this route returns `400 VALIDATION_ERROR`.
- `/batches/{id}/egg-sales` — removed entirely. Egg sales go through `/houses/*`.

### Updated routes

- `POST /farms` (farm onboarding): now also creates the default House record in the same transaction.
- `GET /farms/dashboard`: aggregates across both batches (broilers) and houses (layers).

## Lambda Layout

Each layer-scoped domain gets its own Lambda file under `infra/lambda/`:

```
infra/lambda/
├── house-mgmt/              # NEW: /houses CRUD
├── bird-addition/           # NEW: /houses/{id}/bird-additions
├── house-daily-entry/       # NEW: /houses/{id}/daily
├── house-egg-sales/         # NEW: /houses/{id}/egg-sales
├── house-bird-sales/        # NEW: /houses/{id}/bird-sales
├── house-feed-purchase/     # NEW: /houses/{id}/feed
├── house-expenses/          # NEW: /houses/{id}/expenses
├── house-vaccination/       # NEW: /houses/{id}/vaccinations
├── house-mortality/         # NEW: /houses/{id}/mortality
├── house-home-use/          # NEW: /houses/{id}/home-use
├── batch-mgmt/              # UPDATED: reject flockType='layer' on create
├── daily-entry/             # UPDATED: broiler-only (rename to batch-daily-entry if time)
├── bird-sales/              # UPDATED: broiler-only
├── egg-sales/               # REMOVED (replaced by house-egg-sales)
├── feed-purchase/           # UPDATED: broiler-only
├── expenses/                # UPDATED: broiler-only
├── vaccination/             # UPDATED: broiler-only
├── mortality/               # UPDATED: broiler-only
├── home-use/                # UPDATED: broiler-only
├── farm-onboard/            # UPDATED: auto-create default House
├── dashboard/               # UPDATED: support /houses/{id}/dashboard and aggregate farm dashboard
└── shared/                  # UPDATED: new helpers, new validation schemas
```

### Shared Code Updates

- **`shared/db.ts`**: Add `housePK(farmId, houseId)` helper and SK builders (`SK.house`, `SK.birdAddition`, etc.). Add GSI-3 query helper.
- **`shared/validation.ts`**: Add Zod schemas for House, BirdAddition, HouseDailyEntry, HouseEggSale, HouseBirdSale, HouseFeedPurchase, HouseExpense, HouseVaccination, HouseMortality, HouseHomeUse.
- **`shared/calculations.ts`**: Add `calculateWeightedAverageFlockAge(additions, asOfDate)` that returns age in weeks.
- **`shared/auth.ts`**: Unchanged.

## Frontend Changes

### New Pages
- `HouseListPage` — list, create, archive houses (mirrors BatchListPage but for houses)
- `HouseDashboardPage` — per-house dashboard (mirrors batch dashboard)
- `BirdAdditionPage` — log new bird additions
- `HouseDailyEntryPage` — log daily entry for a house
- (Egg sales, feed purchases, etc. for houses — new or refactored from existing forms)

### Updated Contexts
- `BatchContext` renamed conceptually — keeps batches only. Introduce `HouseContext` for layer houses. `activeBatch` applies to broiler forms; `activeHouse` applies to layer forms.
- `FarmContext` — unchanged.

### Updated Components
- `BottomNav` / `MenuPage` — add "Houses" entry alongside "Batches"
- `EggSalesForm` — refactor to use `activeHouse` instead of searching batches for layer type
- `DailyEntryForm` — split into `BatchDailyEntryForm` and `HouseDailyEntryForm`

### Removed Components
- Layer-specific branching in `DailyEntryForm` (the `isLayer` block)
- Layer-specific logic in `BirdSalesForm` (if any — it's broiler-centric already)
- Any code that checks `batch.flockType === 'layer'` for operational routing

## CDK / Infrastructure Changes

### DatabaseStack
- Add GSI-3 to the table definition with projection type `ALL`
- On first deploy of this change, destroy the existing table (via `cdk destroy` or manual) and redeploy

### ApiStack
- Register new Lambda functions and routes listed above
- Remove or update routes for retired egg-sales Lambda

## Validation and Constraints

### House
- `name` unique per farm (soft-enforced in Lambda; DynamoDB does not enforce)
- Only one `isDefault: true` house per farm (enforced in Lambda on create/update)
- Default house cannot be archived while non-default houses exist

### Bird Addition
- `quantity > 0`
- `costPerBird >= 0`
- `ageAtPlacementWeeks >= 0`
- `totalCost === quantity × costPerBird` (tolerance 0.01)

### House Daily Entry
- `eggsCollected >= 0`, required
- `eggsBroken >= 0`, default 0
- `feedKg`, `waterL` optional; if present, must be `>= 0`
- `mortalityCount >= 0`, default 0
- `mortalityCount <= liveBirdCountAtDate` (soft warning, not hard rejection)

## Derived Computations

### Live Bird Count for a House (at a date)
```
liveBirdCount = Σ(additions.quantity where date <= asOfDate)
              − Σ(daily.mortalityCount where date <= asOfDate)
              − Σ(birdSales.quantitySold where date <= asOfDate)
              − Σ(homeUse.quantity where type='bird' and date <= asOfDate)
```

### Weighted Average Flock Age (weeks)
```
avgAgeWeeks = Σ(addition.quantity × (weeksBetween(addition.date, asOfDate) + addition.ageAtPlacementWeeks))
            / Σ(addition.quantity)
```
where `asOfDate` defaults to today. Additions where all birds have since died/been sold still contribute if their placement remains on record; optionally use `remainingFromAddition` if per-addition depletion tracking is added later. For Phase 1, use raw addition quantities (acceptable approximation for small farms).

### Egg Production Rate (for dashboard card)
```
eggProductionRate = totalEggsCollected / (liveBirdCount × daysInPeriod) × 100
```
(Full hen-day production chart is Phase 2.)

## Testing Strategy

### Unit Tests (Vitest)
- `shared/calculations.test.ts`: new tests for `calculateWeightedAverageFlockAge`
- `shared/validation.test.ts`: schemas for House, BirdAddition, etc.
- Each new Lambda: happy path, validation errors, auth/authz, NotFound cases

### Property Tests (fast-check)
- `calculateWeightedAverageFlockAge`: monotonicity (more days → older), invariants (result always >= max ageAtPlacement)
- BirdAddition validation: totalCost consistency

### Integration Tests
- Farm creation creates default House
- Full layer house lifecycle: create → add birds → log daily entries → record sales → view dashboard

## Deployment Plan

1. Implement spec in a feature branch off `dev`
2. Run all tests locally
3. Push to branch, open PR to `dev` — PR check runs tests
4. Merge to `dev`
5. **Before auto-deploy**: manually destroy the existing `PoultryDevDatabaseStack` table (or accept a scripted step that destroys it as part of deploy)
6. Deploy-dev workflow deploys fresh schema with GSI-3
7. Manual smoke test against dev environment
8. Merge to `main` when ready for prod (prod is not live yet either, so same clean-slate approach applies)

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Forgetting to destroy old table → GSI-3 add fails | Document manual destroy step in tasks.md; confirm in deploy run |
| Default House not created on farm creation | Integration test in `farm-onboard` Lambda |
| Weighted average age math edge cases (empty additions, future dates) | Explicit null-safe return; unit tests |
| GSI-3 write cost | Acceptable at target scale; monitored via CloudWatch |
| Broiler Lambdas accidentally referencing layer code | Separate folders, no cross-imports; lint rule optional |
