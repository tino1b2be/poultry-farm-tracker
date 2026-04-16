import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    eggSale: (date: string, recordId: string) => `EGGSALE#${date}#${recordId}`,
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
import { putItem, getItem } from '../shared/db';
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

const arbCratesSold = fc.integer({ min: 1, max: 500 });

const arbPricePerCrate = fc
  .float({ min: Math.fround(0.01), max: Math.fround(100), noNaN: true })
  .filter((v) => v > 0);

const arbPaymentMethod = fc.constantFrom('cash', 'mobile_money', 'bank_transfer');

const arbOptionalNotes = fc.option(fc.string({ minLength: 1, maxLength: 50 }), { nil: undefined });

// ── Helpers ──────────────────────────────────────────────────────────

function makeEvent(body: Record<string, unknown>): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'POST', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-prop', email: 'prop@test.com' } } },
    },
    rawPath: '/batches/batch-prop/egg-sales',
    body: JSON.stringify(body),
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

function setupMocks(flockType: 'broiler' | 'layer') {
  vi.mocked(extractClaims).mockReturnValue({ userId: 'user-prop', email: 'prop@test.com' });
  vi.mocked(getUserProfile).mockResolvedValue({
    userId: 'user-prop',
    email: 'prop@test.com',
    name: 'Prop User',
    role: 'operator',
    farmId: 'farm-prop',
  });
  vi.mocked(getItem).mockResolvedValue({ flockType, birdsStocked: 200 });
  vi.mocked(putItem).mockResolvedValue(undefined);
}

// **Validates: Requirements 6.4**
describe('Property 22: Egg sales restricted to layer batches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects egg sale requests against broiler batches with INVALID_FLOCK_TYPE', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbDate,
        arbBuyerName,
        arbCratesSold,
        arbPricePerCrate,
        arbPaymentMethod,
        arbOptionalNotes,
        async (date, buyerName, cratesSold, pricePerCrate, paymentMethod, notes) => {
          vi.clearAllMocks();
          setupMocks('broiler');

          const body: Record<string, unknown> = {
            date,
            buyerName,
            cratesSold,
            pricePerCrate,
            paymentMethod,
          };
          if (notes !== undefined) body.notes = notes;

          const event = makeEvent(body);
          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

          expect(result.statusCode).toBe(400);

          const parsed = JSON.parse(result.body as string);
          expect(parsed.error).toBe('INVALID_FLOCK_TYPE');

          // putItem must NOT be called for broiler batches
          expect(putItem).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('accepts egg sale requests against layer batches and persists the record', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbDate,
        arbBuyerName,
        arbCratesSold,
        arbPricePerCrate,
        arbPaymentMethod,
        arbOptionalNotes,
        async (date, buyerName, cratesSold, pricePerCrate, paymentMethod, notes) => {
          vi.clearAllMocks();
          setupMocks('layer');

          const body: Record<string, unknown> = {
            date,
            buyerName,
            cratesSold,
            pricePerCrate,
            paymentMethod,
          };
          if (notes !== undefined) body.notes = notes;

          const event = makeEvent(body);
          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

          expect(result.statusCode).toBe(201);

          // putItem must be called exactly once for layer batches
          expect(putItem).toHaveBeenCalledTimes(1);
        },
      ),
      { numRuns: 100 },
    );
  });
});
