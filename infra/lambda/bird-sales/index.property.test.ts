import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    birdSale: (date: string, recordId: string) => `BIRDSALE#${date}#${recordId}`,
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
import { putItem, query, getItem } from '../shared/db';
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

const arbBuyerName = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), {
    minLength: 1,
    maxLength: 30,
  })
  .filter((s) => s.trim().length > 0);

const arbPaymentMethod = fc.constantFrom('cash', 'mobile_money', 'bank_transfer');

const arbBirdsStocked = fc.integer({ min: 1, max: 5000 });

// Mortality counts per daily entry (small values, summed across entries)
const arbMortalityEntries = fc.array(
  fc.integer({ min: 0, max: 50 }),
  { minLength: 0, maxLength: 20 },
);

const arbPricePerBird = fc.float({ min: Math.fround(0.01), max: Math.fround(500), noNaN: true })
  .filter((v) => v > 0);

// ── Helpers ──────────────────────────────────────────────────────────

function makeEvent(body: Record<string, unknown>): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'POST', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-prop', email: 'prop@test.com' } } },
    },
    rawPath: '/batches/batch-prop/bird-sales',
    body: JSON.stringify(body),
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

function setupMocks(farmId: string, birdsStocked: number, mortalityCounts: number[]) {
  vi.mocked(extractClaims).mockReturnValue({ userId: 'user-prop', email: 'prop@test.com' });
  vi.mocked(getUserProfile).mockResolvedValue({
    userId: 'user-prop',
    email: 'prop@test.com',
    name: 'Prop User',
    role: 'operator',
    farmId,
  });
  // getItem returns batch metadata with birdsStocked
  vi.mocked(getItem).mockResolvedValue({ birdsStocked });
  // query for DAILY# entries returns mortality entries
  vi.mocked(query).mockResolvedValueOnce(
    mortalityCounts.map((mc) => ({ mortalityCount: mc })),
  );
  vi.mocked(putItem).mockResolvedValue(undefined);
}

// **Validates: Requirements 5.4**
describe('Property 23: Bird sale oversell warning', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('includes warning and persists record when quantitySold > liveBirdCount', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbBirdsStocked,
        arbMortalityEntries,
        arbDate,
        arbBuyerName,
        arbPricePerBird,
        arbPaymentMethod,
        async (birdsStocked, mortalityCounts, date, buyerName, pricePerBird, paymentMethod) => {
          vi.clearAllMocks();

          const totalMortality = mortalityCounts.reduce((sum, m) => sum + m, 0);
          const liveBirdCount = birdsStocked - totalMortality;

          // Generate quantitySold that exceeds liveBirdCount
          // Must be > liveBirdCount and >= 1 (validation requires positive integer)
          const minOversell = Math.max(liveBirdCount + 1, 1);
          const quantitySold = minOversell + Math.floor(Math.random() * 100);

          setupMocks('farm-prop', birdsStocked, mortalityCounts);

          const event = makeEvent({
            date,
            buyerName,
            quantitySold,
            pricePerBird,
            paymentMethod,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(201);

          const body = JSON.parse(result.body as string);

          // Warning must be present
          expect(body.warning).toBeDefined();
          expect(typeof body.warning).toBe('string');
          expect(body.warning.length).toBeGreaterThan(0);

          // Record must still be persisted
          expect(putItem).toHaveBeenCalledTimes(1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('does not include warning when quantitySold <= liveBirdCount', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbBirdsStocked,
        arbMortalityEntries,
        arbDate,
        arbBuyerName,
        arbPricePerBird,
        arbPaymentMethod,
        async (birdsStocked, mortalityCounts, date, buyerName, pricePerBird, paymentMethod) => {
          vi.clearAllMocks();

          const totalMortality = mortalityCounts.reduce((sum, m) => sum + m, 0);
          const liveBirdCount = birdsStocked - totalMortality;

          // Skip if liveBirdCount < 1 (can't sell a positive quantity <= 0)
          if (liveBirdCount < 1) return;

          // Generate quantitySold that is <= liveBirdCount and >= 1
          const quantitySold = Math.floor(Math.random() * liveBirdCount) + 1;

          setupMocks('farm-prop', birdsStocked, mortalityCounts);

          const event = makeEvent({
            date,
            buyerName,
            quantitySold,
            pricePerBird,
            paymentMethod,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(201);

          const body = JSON.parse(result.body as string);

          // No warning field should be present
          expect(body.warning).toBeUndefined();

          // Record must still be persisted
          expect(putItem).toHaveBeenCalledTimes(1);
        },
      ),
      { numRuns: 100 },
    );
  });
});
