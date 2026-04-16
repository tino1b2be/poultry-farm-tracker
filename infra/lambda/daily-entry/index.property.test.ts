import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
    daily: (date: string) => `DAILY#${date}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

// ── Generators ───────────────────────────────────────────────────────

const arbFarmId = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')), {
    minLength: 4,
    maxLength: 20,
  })
  .filter((s) => s.trim().length > 0);

const arbBatchId = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789-'.split('')), {
    minLength: 4,
    maxLength: 36,
  })
  .filter((s) => s.trim().length > 0);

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

// Start date must be before or equal to entry date
const arbStartAndEntryDate = arbDate.chain((startDate) => {
  const [sy, sm, sd] = startDate.split('-').map(Number);
  return fc
    .integer({ min: 0, max: 60 })
    .map((offset) => {
      const start = new Date(sy, sm - 1, sd);
      const entry = new Date(start.getTime() + offset * 86400000);
      const ey = entry.getFullYear();
      const em = String(entry.getMonth() + 1).padStart(2, '0');
      const ed = String(entry.getDate()).padStart(2, '0');
      return { startDate, entryDate: `${ey}-${em}-${ed}` };
    });
});

const arbNonNegNum = fc.float({ min: 0, max: Math.fround(999), noNaN: true });
const arbNonNegInt = fc.integer({ min: 0, max: 500 });

const arbDailyValues = fc.record({
  feedKg: arbNonNegNum,
  waterL: arbNonNegNum,
  mortalityCount: arbNonNegInt,
  notes: fc.oneof(fc.constant(null), fc.string({ minLength: 1, maxLength: 50 })),
});

// ── Helpers ──────────────────────────────────────────────────────────

function makePostEvent(batchId: string, body: object): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'POST', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-123', email: 'test@example.com' } } },
    },
    rawPath: `/batches/${batchId}/daily`,
    body: JSON.stringify(body),
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

// **Validates: Requirements 3.8**
describe('Property 8: Daily entry upsert idempotence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
  });

  it('two saves for the same batch+date produce exactly one record with the second save values', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbBatchId,
        arbStartAndEntryDate,
        arbDailyValues,
        arbDailyValues,
        async (farmId, batchId, dates, firstValues, secondValues) => {
          vi.clearAllMocks();

          const { startDate, entryDate } = dates;

          // Set up auth
          vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: 'user-123',
            email: 'test@example.com',
            name: 'Test User',
            role: 'operator',
            farmId,
          });

          // Batch exists as a broiler batch
          vi.mocked(getItem).mockResolvedValue({
            batchId,
            farmId,
            flockType: 'broiler',
            name: 'Test Batch',
            birdsStocked: 500,
            startDate,
            status: 'active',
          });

          // Track all putItem calls
          const putCalls: Record<string, unknown>[] = [];
          vi.mocked(putItem).mockImplementation(async (item: Record<string, unknown>) => {
            putCalls.push(item);
          });

          // ── First save ──
          const firstBody = { date: entryDate, ...firstValues };
          const firstEvent = makePostEvent(batchId, firstBody);
          const firstResult = (await handler(firstEvent)) as APIGatewayProxyStructuredResultV2;
          expect(firstResult.statusCode).toBe(200);

          // ── Second save (same batch + date, different values) ──
          const secondBody = { date: entryDate, ...secondValues };
          const secondEvent = makePostEvent(batchId, secondBody);
          const secondResult = (await handler(secondEvent)) as APIGatewayProxyStructuredResultV2;
          expect(secondResult.statusCode).toBe(200);

          // ── Verify putItem was called exactly twice ──
          expect(putCalls).toHaveLength(2);

          // ── Both calls use the same PK+SK (same batch + date) ──
          const expectedPK = `FARM#${farmId}#BATCH#${batchId}`;
          const expectedSK = `DAILY#${entryDate}`;

          expect(putCalls[0].PK).toBe(expectedPK);
          expect(putCalls[0].SK).toBe(expectedSK);
          expect(putCalls[1].PK).toBe(expectedPK);
          expect(putCalls[1].SK).toBe(expectedSK);

          // ── The second call's values are the final state ──
          const finalRecord = putCalls[1];
          expect(finalRecord.feedKg).toBe(secondValues.feedKg);
          expect(finalRecord.waterL).toBe(secondValues.waterL);
          expect(finalRecord.mortalityCount).toBe(secondValues.mortalityCount);
          expect(finalRecord.notes).toBe(secondValues.notes);

          // ── The response from the second call reflects the second values ──
          const responseBody = JSON.parse(secondResult.body as string);
          expect(responseBody.feedKg).toBe(secondValues.feedKg);
          expect(responseBody.waterL).toBe(secondValues.waterL);
          expect(responseBody.mortalityCount).toBe(secondValues.mortalityCount);
          expect(responseBody.date).toBe(entryDate);
          expect(responseBody.batchId).toBe(batchId);
        },
      ),
      { numRuns: 100 },
    );
  });
});
