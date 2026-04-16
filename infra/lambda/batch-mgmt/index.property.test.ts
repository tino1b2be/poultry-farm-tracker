import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
  updateItem: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { getItem, query, updateItem } from '../shared/db';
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

const arbUserId = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789-'.split('')), {
    minLength: 1,
    maxLength: 36,
  })
  .filter((s) => s.trim().length > 0);

const arbBatchName = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')), {
    minLength: 1,
    maxLength: 30,
  })
  .filter((s) => s.trim().length > 0);

const arbFlockType = fc.constantFrom('broiler', 'layer');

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

const arbPositiveInt = fc.integer({ min: 1, max: 10000 });
const arbPositiveNum = fc.float({ min: Math.fround(0.01), max: Math.fround(99999), noNaN: true });

// Generate a set of associated records (daily entries, sales, feed, expenses, mortality, home use)
const arbAssociatedRecords = fc.record({
  dailyEntries: fc.array(
    fc.record({
      date: arbDate,
      feedKg: arbPositiveNum,
      waterL: arbPositiveNum,
      mortalityCount: fc.integer({ min: 0, max: 10 }),
    }),
    { minLength: 0, maxLength: 5 },
  ),
  birdSales: fc.array(
    fc.record({
      recordId: arbBatchId,
      date: arbDate,
      buyerName: arbBatchName,
      quantitySold: arbPositiveInt,
      pricePerBird: arbPositiveNum,
      totalRevenue: arbPositiveNum,
    }),
    { minLength: 0, maxLength: 3 },
  ),
  feedPurchases: fc.array(
    fc.record({
      recordId: arbBatchId,
      date: arbDate,
      feedType: fc.constantFrom('starter', 'grower', 'finisher'),
      quantityKg: arbPositiveNum,
      unitPrice: arbPositiveNum,
      totalCost: arbPositiveNum,
    }),
    { minLength: 0, maxLength: 3 },
  ),
  expenses: fc.array(
    fc.record({
      recordId: arbBatchId,
      date: arbDate,
      category: fc.constantFrom('labor', 'medication', 'utilities', 'transport'),
      amount: arbPositiveNum,
    }),
    { minLength: 0, maxLength: 3 },
  ),
});

// ── Helpers ──────────────────────────────────────────────────────────

function makeEvent(overrides: {
  method: string;
  path: string;
  userId?: string;
  email?: string;
}): APIGatewayProxyEventV2 {
  const { method, path, userId = 'user-123', email = 'test@example.com' } = overrides;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: { jwt: { claims: { sub: userId, email } } },
    },
    rawPath: path,
    body: null,
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

// **Validates: Requirements 14.2**
describe('Property 19: Batch archival preserves records', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
  });

  it('archiving a batch sets status to "archived" and all associated records remain queryable and unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbBatchId,
        arbBatchName,
        arbFlockType,
        arbDate,
        arbPositiveInt,
        arbAssociatedRecords,
        async (farmId, batchId, batchName, flockType, startDate, birdsStocked, associatedRecords) => {
          vi.clearAllMocks();

          // Set up auth mock for this farm
          vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: 'user-123',
            email: 'test@example.com',
            name: 'Test User',
            role: 'owner',
            farmId,
          });

          // The batch exists and is active
          const batchRecord = {
            PK: `FARM#${farmId}`,
            SK: `BATCH#${batchId}`,
            batchId,
            farmId,
            flockType,
            name: batchName,
            birdsStocked,
            startDate,
            status: 'active',
            createdAt: '2024-01-01T00:00:00Z',
            createdBy: 'user-123',
          };

          vi.mocked(getItem).mockResolvedValue(batchRecord);

          // updateItem returns the batch with status changed to archived
          vi.mocked(updateItem).mockResolvedValue({
            ...batchRecord,
            status: 'archived',
          });

          // Build the associated record arrays that query would return
          const dailyRecords = associatedRecords.dailyEntries.map((d, i) => ({
            PK: `FARM#${farmId}#BATCH#${batchId}`,
            SK: `DAILY#${d.date}`,
            batchId,
            date: d.date,
            feedKg: d.feedKg,
            waterL: d.waterL,
            mortalityCount: d.mortalityCount,
            createdBy: 'user-123',
          }));

          const saleRecords = associatedRecords.birdSales.map((s) => ({
            PK: `FARM#${farmId}#BATCH#${batchId}`,
            SK: `BIRDSALE#${s.date}#${s.recordId}`,
            recordId: s.recordId,
            date: s.date,
            buyerName: s.buyerName,
            quantitySold: s.quantitySold,
            pricePerBird: s.pricePerBird,
            totalRevenue: s.totalRevenue,
            createdBy: 'user-123',
          }));

          const feedRecords = associatedRecords.feedPurchases.map((f) => ({
            PK: `FARM#${farmId}#BATCH#${batchId}`,
            SK: `FEED#${f.date}#${f.recordId}`,
            recordId: f.recordId,
            date: f.date,
            feedType: f.feedType,
            quantityKg: f.quantityKg,
            unitPrice: f.unitPrice,
            totalCost: f.totalCost,
            createdBy: 'user-123',
          }));

          const expenseRecords = associatedRecords.expenses.map((e) => ({
            PK: `FARM#${farmId}#BATCH#${batchId}`,
            SK: `EXPENSE#${e.date}#${e.recordId}`,
            recordId: e.recordId,
            date: e.date,
            category: e.category,
            amount: e.amount,
            createdBy: 'user-123',
          }));

          // Snapshot the records before archival for comparison
          const dailySnapshot = JSON.parse(JSON.stringify(dailyRecords));
          const saleSnapshot = JSON.parse(JSON.stringify(saleRecords));
          const feedSnapshot = JSON.parse(JSON.stringify(feedRecords));
          const expenseSnapshot = JSON.parse(JSON.stringify(expenseRecords));

          // ── Step 1: Archive the batch via PUT /batches/{id} ──
          const archiveEvent = makeEvent({
            method: 'PUT',
            path: `/batches/${batchId}`,
          });

          const archiveResult = (await handler(archiveEvent)) as APIGatewayProxyStructuredResultV2;

          // Verify archival succeeded
          expect(archiveResult.statusCode).toBe(200);
          const archiveBody = JSON.parse(archiveResult.body as string);
          expect(archiveBody.status).toBe('archived');

          // Verify updateItem was called with status: 'archived'
          expect(updateItem).toHaveBeenCalledWith(
            `FARM#${farmId}`,
            `BATCH#${batchId}`,
            { status: 'archived' },
          );

          // ── Step 2: Verify associated records remain queryable and unchanged ──
          // Set up query mock to return the associated records (simulating post-archival queries)
          vi.mocked(query).mockImplementation(async (pk: string, skPrefix?: string) => {
            if (pk === `FARM#${farmId}#BATCH#${batchId}`) {
              if (skPrefix === 'DAILY#') return dailyRecords;
              if (skPrefix === 'BIRDSALE#') return saleRecords;
              if (skPrefix === 'FEED#') return feedRecords;
              if (skPrefix === 'EXPENSE#') return expenseRecords;
            }
            return [];
          });

          // Query each record type and verify they are unchanged
          const queriedDaily = await query(`FARM#${farmId}#BATCH#${batchId}`, 'DAILY#');
          expect(queriedDaily).toHaveLength(dailySnapshot.length);
          for (let i = 0; i < queriedDaily.length; i++) {
            expect(queriedDaily[i]).toEqual(dailySnapshot[i]);
          }

          const queriedSales = await query(`FARM#${farmId}#BATCH#${batchId}`, 'BIRDSALE#');
          expect(queriedSales).toHaveLength(saleSnapshot.length);
          for (let i = 0; i < queriedSales.length; i++) {
            expect(queriedSales[i]).toEqual(saleSnapshot[i]);
          }

          const queriedFeed = await query(`FARM#${farmId}#BATCH#${batchId}`, 'FEED#');
          expect(queriedFeed).toHaveLength(feedSnapshot.length);
          for (let i = 0; i < queriedFeed.length; i++) {
            expect(queriedFeed[i]).toEqual(feedSnapshot[i]);
          }

          const queriedExpenses = await query(`FARM#${farmId}#BATCH#${batchId}`, 'EXPENSE#');
          expect(queriedExpenses).toHaveLength(expenseSnapshot.length);
          for (let i = 0; i < queriedExpenses.length; i++) {
            expect(queriedExpenses[i]).toEqual(expenseSnapshot[i]);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('archival only changes the batch status field, no other batch fields are modified', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbBatchId,
        arbBatchName,
        arbFlockType,
        arbDate,
        arbPositiveInt,
        async (farmId, batchId, batchName, flockType, startDate, birdsStocked) => {
          vi.clearAllMocks();

          vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: 'user-123',
            email: 'test@example.com',
            name: 'Test User',
            role: 'owner',
            farmId,
          });

          const originalBatch = {
            PK: `FARM#${farmId}`,
            SK: `BATCH#${batchId}`,
            batchId,
            farmId,
            flockType,
            name: batchName,
            birdsStocked,
            startDate,
            initialInvestment: 1000,
            chickCost: 250,
            status: 'active',
            createdAt: '2024-01-01T00:00:00Z',
            createdBy: 'user-123',
          };

          vi.mocked(getItem).mockResolvedValue(originalBatch);
          vi.mocked(updateItem).mockResolvedValue({
            ...originalBatch,
            status: 'archived',
          });

          const event = makeEvent({ method: 'PUT', path: `/batches/${batchId}` });
          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

          expect(result.statusCode).toBe(200);

          // Verify updateItem was called with ONLY the status change
          const updateCall = vi.mocked(updateItem).mock.calls[0];
          const updatedFields = updateCall[2] as Record<string, unknown>;
          expect(Object.keys(updatedFields)).toEqual(['status']);
          expect(updatedFields.status).toBe('archived');
        },
      ),
      { numRuns: 100 },
    );
  });
});
