import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
    vaccination: (date: string, recordId: string) => `VAC#${date}#${recordId}`,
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

// Mock crypto.randomUUID
vi.mock('crypto', () => ({
  randomUUID: () => 'test-uuid-prop',
}));

import { handler } from './index';
import { query, getItem } from '../shared/db';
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

const arbVaccineName = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ '.split('')), {
    minLength: 1,
    maxLength: 30,
  })
  .filter((s) => s.trim().length > 0);

const arbMethod = fc.constantFrom('oral', 'injection', 'spray', 'eye_drop');

const arbVaccinationRecord = fc.tuple(arbDate, arbVaccineName, arbMethod).map(([date, vaccineName, method]) => ({
  recordId: `rec-${date}-${Math.random().toString(36).slice(2, 8)}`,
  batchId: 'batch-prop',
  date,
  vaccineName,
  method,
  dosage: '1ml',
  birdAge: 10,
  notes: null,
  createdBy: 'user-prop',
  createdAt: new Date().toISOString(),
}));

// Generate a set of vaccination records (2 to 20) with random dates
const arbVaccinationRecords = fc.array(arbVaccinationRecord, { minLength: 2, maxLength: 20 });

// ── Helpers ──────────────────────────────────────────────────────────

function makeGetEvent(batchId: string): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'GET', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-prop', email: 'prop@test.com' } } },
    },
    rawPath: `/batches/${batchId}/vaccinations`,
    body: null,
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

function setupMocks(records: Record<string, unknown>[]) {
  vi.mocked(extractClaims).mockReturnValue({ userId: 'user-prop', email: 'prop@test.com' });
  vi.mocked(getUserProfile).mockResolvedValue({
    userId: 'user-prop',
    email: 'prop@test.com',
    name: 'Prop User',
    role: 'operator',
    farmId: 'farm-prop',
  });
  vi.mocked(getItem).mockResolvedValue({
    PK: 'FARM#farm-prop',
    SK: 'BATCH#batch-prop',
    batchId: 'batch-prop',
    farmId: 'farm-prop',
    flockType: 'broiler',
    birdsStocked: 500,
    startDate: '2020-01-01',
    status: 'active',
  });
  // Return records in the order provided (random order from generator)
  vi.mocked(query).mockResolvedValue(records);
}

// **Validates: Requirements 8.3**
describe('Property 18: Vaccination records sorted by date descending', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns vaccination records sorted by date descending regardless of input order', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbVaccinationRecords,
        async (records) => {
          vi.clearAllMocks();
          setupMocks(records);

          const event = makeGetEvent('batch-prop');
          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

          expect(result.statusCode).toBe(200);

          const body = JSON.parse(result.body as string);
          const vaccinations = body.vaccinations as { date: string }[];

          // Verify same count returned
          expect(vaccinations).toHaveLength(records.length);

          // Verify sorted by date descending: each date >= the next
          for (let i = 0; i < vaccinations.length - 1; i++) {
            expect(vaccinations[i].date >= vaccinations[i + 1].date).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
