import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  SK: {
    inventory: (itemName: string, date: string, recordId: string) =>
      `INV#${itemName}#${date}#${recordId}`,
  },
  putItem: vi.fn(),
  query: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

// Mock crypto.randomUUID
let uuidCounter = 0;
vi.mock('crypto', () => ({
  randomUUID: () => `uuid-${++uuidCounter}`,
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

const arbUnit = fc.constantFrom('kg', 'L', 'pieces', 'bags');

/** Generate a single inventory entry with random quantityIn/quantityUsed */
const arbInventoryEntry = fc.record({
  date: arbDate,
  quantityIn: fc.integer({ min: 0, max: 500 }),
  quantityUsed: fc.integer({ min: 0, max: 500 }),
  unit: arbUnit,
});

/** Generate a sequence of 2-10 inventory entries for the same item */
const arbInventorySequence = fc.array(arbInventoryEntry, { minLength: 2, maxLength: 10 });

// ── Helpers ──────────────────────────────────────────────────────────

function makePostEvent(body: Record<string, unknown>): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'POST', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-prop', email: 'prop@test.com' } } },
    },
    rawPath: '/farms/inventory',
    body: JSON.stringify(body),
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

function setupAuthMocks() {
  vi.mocked(extractClaims).mockReturnValue({ userId: 'user-prop', email: 'prop@test.com' });
  vi.mocked(getUserProfile).mockResolvedValue({
    userId: 'user-prop',
    email: 'prop@test.com',
    name: 'Prop User',
    role: 'operator',
    farmId: 'farm-prop',
  });
}

// **Validates: Requirements 10.2**
describe('Property 9: Inventory running balance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    uuidCounter = 0;
  });

  it('running balance after each entry equals cumulative sum of (quantityIn - quantityUsed)', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbInventorySequence,
        async (entries) => {
          vi.clearAllMocks();
          uuidCounter = 0;

          const itemName = 'TestItem';

          // Track saved entries to feed back into query mock
          const savedEntries: Record<string, unknown>[] = [];
          let expectedCumulativeBalance = 0;

          for (const entry of entries) {
            setupAuthMocks();

            // Mock query to return all previously saved entries for this item
            vi.mocked(query).mockResolvedValue([...savedEntries]);

            // Capture the record saved by putItem
            let capturedRecord: Record<string, unknown> | null = null;
            vi.mocked(putItem).mockImplementation(async (record) => {
              capturedRecord = record;
            });

            const event = makePostEvent({
              date: entry.date,
              itemName,
              quantityIn: entry.quantityIn,
              quantityUsed: entry.quantityUsed,
              unit: entry.unit,
            });

            const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
            expect(result.statusCode).toBe(201);

            const body = JSON.parse(result.body as string);

            // Update expected cumulative balance
            expectedCumulativeBalance += entry.quantityIn - entry.quantityUsed;

            // Verify running balance matches cumulative sum
            expect(body.runningBalance).toBe(expectedCumulativeBalance);

            // Add the captured record to savedEntries for the next iteration
            if (capturedRecord) {
              savedEntries.push(capturedRecord);
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});
