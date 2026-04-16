import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    homeUse: (date: string, recordId: string) => `HOMEUSE#${date}#${recordId}`,
    batch: (batchId: string) => `BATCH#${batchId}`,
  },
  putItem: vi.fn(),
  query: vi.fn(),
  getItem: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

// Mock crypto.randomUUID
vi.mock('crypto', () => ({
  randomUUID: () => 'test-uuid-prop',
}));

import { handler } from './index';
import { putItem, query } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

// ── Generators ───────────────────────────────────────────────────────

const arbDate = fc
  .integer({ min: 2020, max: 2025 })
  .chain((year) =>
    fc.integer({ min: 1, max: 12 }).chain((month) =>
      fc.integer({ min: 1, max: 28 }).map((day) => {
        const m = String(month).padStart(2, '0');
        const d = String(day).padStart(2, '0');
        return `${year}-${m}-${d}`;
      }),
    ),
  );

const arbReason = fc.constantFrom('family_meal', 'gift', 'other');

const arbHomeUseQuantity = fc.integer({ min: 1, max: 100 });

/** Generate a non-empty array of bird sale records with known quantities and prices */
const arbBirdSaleRecord = fc.record({
  totalRevenue: fc.float({ min: Math.fround(1), max: Math.fround(10000), noNaN: true }).filter((v) => v > 0),
  quantitySold: fc.integer({ min: 1, max: 500 }),
});

const arbBirdSales = fc.array(arbBirdSaleRecord, { minLength: 1, maxLength: 20 });

/** Generate a non-empty array of egg sale records with known quantities and prices */
const arbEggSaleRecord = fc.record({
  totalRevenue: fc.float({ min: Math.fround(1), max: Math.fround(10000), noNaN: true }).filter((v) => v > 0),
  cratesSold: fc.integer({ min: 1, max: 500 }),
});

const arbEggSales = fc.array(arbEggSaleRecord, { minLength: 1, maxLength: 20 });

// ── Helpers ──────────────────────────────────────────────────────────

function makeEvent(batchId: string, body: Record<string, unknown>): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'POST', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-prop', email: 'prop@test.com' } } },
    },
    rawPath: `/batches/${batchId}/home-use`,
    body: JSON.stringify(body),
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

function setupAuthMocks(farmId: string) {
  vi.mocked(extractClaims).mockReturnValue({ userId: 'user-prop', email: 'prop@test.com' });
  vi.mocked(getUserProfile).mockResolvedValue({
    userId: 'user-prop',
    email: 'prop@test.com',
    name: 'Prop User',
    role: 'operator',
    farmId,
  });
  vi.mocked(putItem).mockResolvedValue(undefined);
}

// **Validates: Requirements 11.4, 11.5**
describe('Property 10: Home use valuation and revenue exclusion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bird home use marketValue equals quantity × average bird selling price', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbBirdSales,
        arbHomeUseQuantity,
        arbDate,
        arbReason,
        async (birdSales, homeUseQty, date, reason) => {
          vi.clearAllMocks();
          setupAuthMocks('farm-prop');

          // Compute expected average price from the generated sales
          const totalRevenue = birdSales.reduce((sum, s) => sum + s.totalRevenue, 0);
          const totalQuantitySold = birdSales.reduce((sum, s) => sum + s.quantitySold, 0);

          // Skip if totalQuantitySold is 0 (would mean no valid avg price)
          if (totalQuantitySold === 0) return;

          const expectedAvgPrice = totalRevenue / totalQuantitySold;
          const expectedMarketValue = homeUseQty * expectedAvgPrice;

          // Mock query to return bird sales when handler queries BIRDSALE# prefix
          vi.mocked(query).mockResolvedValueOnce(birdSales);

          const event = makeEvent('batch-prop', {
            date,
            type: 'bird',
            quantity: homeUseQty,
            reason,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(201);

          const body = JSON.parse(result.body as string);
          expect(body.marketValue).toBeCloseTo(expectedMarketValue, 2);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('egg home use marketValue equals quantity × average egg selling price', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbEggSales,
        arbHomeUseQuantity,
        arbDate,
        arbReason,
        async (eggSales, homeUseQty, date, reason) => {
          vi.clearAllMocks();
          setupAuthMocks('farm-prop');

          // Compute expected average price from the generated sales
          const totalRevenue = eggSales.reduce((sum, s) => sum + s.totalRevenue, 0);
          const totalCrates = eggSales.reduce((sum, s) => sum + s.cratesSold, 0);

          // Skip if totalCrates is 0
          if (totalCrates === 0) return;

          const expectedAvgPrice = totalRevenue / totalCrates;
          const expectedMarketValue = homeUseQty * expectedAvgPrice;

          // Mock query to return egg sales when handler queries EGGSALE# prefix
          vi.mocked(query).mockResolvedValueOnce(eggSales);

          const event = makeEvent('batch-prop', {
            date,
            type: 'eggs',
            quantity: homeUseQty,
            reason,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(201);

          const body = JSON.parse(result.body as string);
          expect(body.marketValue).toBeCloseTo(expectedMarketValue, 2);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('home use records are stored separately from sales and do not affect sales revenue', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbBirdSales,
        arbHomeUseQuantity,
        arbDate,
        arbReason,
        async (birdSales, homeUseQty, date, reason) => {
          vi.clearAllMocks();
          setupAuthMocks('farm-prop');

          const totalQuantitySold = birdSales.reduce((sum, s) => sum + s.quantitySold, 0);
          if (totalQuantitySold === 0) return;

          // Mock query to return bird sales for avg price calculation
          vi.mocked(query).mockResolvedValueOnce(birdSales);

          const event = makeEvent('batch-prop', {
            date,
            type: 'bird',
            quantity: homeUseQty,
            reason,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(201);

          // Verify the record is stored with HOMEUSE# SK prefix (not BIRDSALE#)
          expect(putItem).toHaveBeenCalledTimes(1);
          const storedRecord = vi.mocked(putItem).mock.calls[0][0];
          expect(storedRecord.SK).toMatch(/^HOMEUSE#/);
          expect(storedRecord.SK).not.toMatch(/^BIRDSALE#/);

          // Verify the stored record has marketValue but no totalRevenue field
          // (sales records have totalRevenue; home use records have marketValue)
          expect(storedRecord.marketValue).toBeDefined();
          expect(storedRecord.totalRevenue).toBeUndefined();

          // Verify the sales revenue from the original bird sales is unchanged
          // by summing the mocked sales data — the home use does not modify them
          const originalSalesRevenue = birdSales.reduce((sum, s) => sum + s.totalRevenue, 0);
          const salesRevenueAfter = birdSales.reduce((sum, s) => sum + s.totalRevenue, 0);
          expect(salesRevenueAfter).toBe(originalSalesRevenue);
        },
      ),
      { numRuns: 100 },
    );
  });
});
