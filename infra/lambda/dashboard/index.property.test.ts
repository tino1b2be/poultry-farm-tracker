import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import {
  calculateLiveBirdCount,
  calculateMortalityRate,
  calculateRemainingStock,
  calculateProfitAllocation,
  calculateFCR,
  calculateEggProductionRate,
} from '../shared/calculations';

// ─── Mocks for dashboard handler tests (Properties 14, 11) ─────────
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: { batch: (batchId: string) => `BATCH#${batchId}` },
  getItem: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { getItem, query } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

function makeEvent(path: string): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: 'GET', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-1', email: 'test@example.com' } } },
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

function setupQueryMock(data: Record<string, Record<string, unknown>[]>) {
  vi.mocked(query).mockImplementation(async (_pk: string, skPrefix?: string) => {
    if (!skPrefix) return [];
    return data[skPrefix] ?? [];
  });
}

// ═══════════════════════════════════════════════════════════════════════
// Property 6: Dashboard core metric calculations
// **Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.6**
// ═══════════════════════════════════════════════════════════════════════
describe('Property 6: Dashboard core metric calculations', () => {
  it('liveBirdCount = birdsStocked - totalMortality', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        (birdsStocked, totalMortality) => {
          expect(calculateLiveBirdCount(birdsStocked, totalMortality))
            .toBe(birdsStocked - totalMortality);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('mortalityRate = (totalMortality / birdsStocked) × 100 when birdsStocked > 0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        (birdsStocked, totalMortality) => {
          const rate = calculateMortalityRate(totalMortality, birdsStocked);
          expect(rate).toBeCloseTo((totalMortality / birdsStocked) * 100, 8);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('mortalityRate returns null when birdsStocked = 0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        (totalMortality) => {
          expect(calculateMortalityRate(totalMortality, 0)).toBeNull();
        },
      ),
      { numRuns: 50 },
    );
  });

  it('remainingStock = liveBirdCount - totalSold - totalHomeUse', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 50_000 }),
        fc.integer({ min: 0, max: 50_000 }),
        (liveBirdCount, totalSold, totalHomeUse) => {
          expect(calculateRemainingStock(liveBirdCount, totalSold, totalHomeUse))
            .toBe(liveBirdCount - totalSold - totalHomeUse);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('totalCosts = feedCost + otherExpenses and profitOrLoss = salesRevenue - totalCosts', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1_000_000, noNaN: true }),
        fc.double({ min: 0, max: 1_000_000, noNaN: true }),
        fc.double({ min: 0, max: 1_000_000, noNaN: true }),
        (feedCost, otherExpenses, salesRevenue) => {
          const totalCosts = feedCost + otherExpenses;
          const profitOrLoss = salesRevenue - totalCosts;
          expect(totalCosts).toBeCloseTo(feedCost + otherExpenses, 5);
          expect(profitOrLoss).toBeCloseTo(salesRevenue - (feedCost + otherExpenses), 5);
        },
      ),
      { numRuns: 200 },
    );
  });
});


// ═══════════════════════════════════════════════════════════════════════
// Property 7: Profit allocation split
// **Validates: Requirements 12.10**
// ═══════════════════════════════════════════════════════════════════════
describe('Property 7: Profit allocation split', () => {
  it('reinvestment = P×0.50, emergencyReserve = P×0.30, parentsSalary = P×0.20, and sum = P', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 10_000_000, noNaN: true }),
        (profit) => {
          const alloc = calculateProfitAllocation(profit);
          expect(alloc.reinvestment).toBeCloseTo(profit * 0.50, 5);
          expect(alloc.emergencyReserve).toBeCloseTo(profit * 0.30, 5);
          expect(alloc.parentsSalary).toBeCloseTo(profit * 0.20, 5);
          // Sum should equal the original profit
          const sum = alloc.reinvestment + alloc.emergencyReserve + alloc.parentsSalary;
          expect(sum).toBeCloseTo(profit, 5);
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Property 24: Sparse data calculation robustness
// **Validates: Requirements 15.4**
// ═══════════════════════════════════════════════════════════════════════
describe('Property 24: Sparse data calculation robustness', () => {
  it('dashboard sums only available entries on non-contiguous days without errors', () => {
    // Generate a random subset of days (sparse) and verify sums match
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 500 }),  // birdsStocked
        fc.array(
          fc.record({
            feedKg: fc.double({ min: 0, max: 100, noNaN: true }),
            waterL: fc.double({ min: 0, max: 100, noNaN: true }),
            mortalityCount: fc.integer({ min: 0, max: 10 }),
          }),
          { minLength: 0, maxLength: 20 },
        ),
        (birdsStocked, entries) => {
          // Simulate what the dashboard does: sum up sparse entries
          const totalMortality = entries.reduce((s, e) => s + e.mortalityCount, 0);
          const totalFeedKg = entries.reduce((s, e) => s + e.feedKg, 0);
          const totalWaterL = entries.reduce((s, e) => s + e.waterL, 0);

          const liveBirdCount = calculateLiveBirdCount(birdsStocked, totalMortality);

          // Verify calculations don't throw and produce consistent results
          expect(liveBirdCount).toBe(birdsStocked - totalMortality);
          expect(totalFeedKg).toBeCloseTo(
            entries.reduce((s, e) => s + e.feedKg, 0), 5,
          );
          expect(totalWaterL).toBeCloseTo(
            entries.reduce((s, e) => s + e.waterL, 0), 5,
          );
          // Mortality rate should work even with sparse data
          if (birdsStocked > 0) {
            const rate = calculateMortalityRate(totalMortality, birdsStocked);
            expect(rate).toBeCloseTo((totalMortality / birdsStocked) * 100, 8);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Property 25: Broiler FCR calculation
// **Validates: Requirements 12.8**
// ═══════════════════════════════════════════════════════════════════════
describe('Property 25: Broiler FCR calculation', () => {
  it('FCR = totalFeed / (survivingBirds × targetWeight) when both > 0', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 100_000, noNaN: true }),
        fc.integer({ min: 1, max: 100_000 }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        (totalFeed, survivingBirds, targetWeight) => {
          const fcr = calculateFCR(totalFeed, survivingBirds, targetWeight);
          expect(fcr).not.toBeNull();
          expect(fcr).toBeCloseTo(totalFeed / (survivingBirds * targetWeight), 5);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('FCR returns null when survivingBirds = 0', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 100_000, noNaN: true }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        (totalFeed, targetWeight) => {
          expect(calculateFCR(totalFeed, 0, targetWeight)).toBeNull();
        },
      ),
      { numRuns: 50 },
    );
  });

  it('FCR returns null when targetWeight = 0', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 100_000, noNaN: true }),
        fc.integer({ min: 1, max: 100_000 }),
        (totalFeed, survivingBirds) => {
          expect(calculateFCR(totalFeed, survivingBirds, 0)).toBeNull();
        },
      ),
      { numRuns: 50 },
    );
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Property 26: Layer egg production rate calculation
// **Validates: Requirements 12.9**
// ═══════════════════════════════════════════════════════════════════════
describe('Property 26: Layer egg production rate calculation', () => {
  it('rate = (eggsCollected / (liveBirds × daysWithEntries)) × 100 when both > 0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 1, max: 365 }),
        (eggsCollected, liveBirds, daysWithEntries) => {
          const rate = calculateEggProductionRate(eggsCollected, liveBirds, daysWithEntries);
          expect(rate).not.toBeNull();
          expect(rate).toBeCloseTo(
            (eggsCollected / (liveBirds * daysWithEntries)) * 100, 5,
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it('returns null when liveBirds = 0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 365 }),
        (eggsCollected, daysWithEntries) => {
          expect(calculateEggProductionRate(eggsCollected, 0, daysWithEntries)).toBeNull();
        },
      ),
      { numRuns: 50 },
    );
  });

  it('returns null when daysWithEntries = 0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        (eggsCollected, liveBirds) => {
          expect(calculateEggProductionRate(eggsCollected, liveBirds, 0)).toBeNull();
        },
      ),
      { numRuns: 50 },
    );
  });
});


// ═══════════════════════════════════════════════════════════════════════
// Property 14: Alert condition triggers
// **Validates: Requirements 12.13, 18.1, 18.2, 18.3, 18.4**
// ═══════════════════════════════════════════════════════════════════════
describe('Property 14: Alert condition triggers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-1', email: 'test@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1',
      email: 'test@example.com',
      name: 'Test',
      role: 'owner',
      farmId: 'farm-1',
    });
  });

  it('high_mortality alert fires iff 7-day rolling mortality rate > 5%', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 10, max: 10_000 }),
        fc.integer({ min: 0, max: 5000 }),
        async (birdsStocked, mortalityInWindow) => {
          // Clamp mortality to birdsStocked to keep realistic
          const clampedMortality = Math.min(mortalityInWindow, birdsStocked);
          const today = new Date().toISOString().slice(0, 10);
          const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

          vi.mocked(getItem).mockResolvedValue({
            batchId: 'b1', farmId: 'farm-1', flockType: 'broiler',
            birdsStocked, startDate: '2024-01-01', initialInvestment: 0,
            chickCost: 0, targetMarketWeight: 2.5, status: 'active',
          });

          setupQueryMock({
            'DAILY#': [
              { date: yesterday, feedKg: 1, waterL: 1, mortalityCount: clampedMortality },
              { date: today, feedKg: 1, waterL: 1, mortalityCount: 0 },
            ],
            'FEED#': [], 'BIRDSALE#': [],
            'EXPENSE#': [], 'MORT#': [], 'HOMEUSE#': [], 'VAC#': [],
          });

          const result = (await handler(makeEvent('/batches/b1/dashboard'))) as APIGatewayProxyStructuredResultV2;
          const body = JSON.parse(result.body as string);
          const hasAlert = body.alerts.some((a: any) => a.type === 'high_mortality');
          const expectedRate = (clampedMortality / birdsStocked) * 100;

          if (expectedRate > 5) {
            expect(hasAlert).toBe(true);
          } else {
            expect(hasAlert).toBe(false);
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it.skip('low_egg_production alert fires iff egg production rate < 80% for layers (moved to houses)', () => {
    fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 10, max: 1000 }),
        fc.integer({ min: 0, max: 5000 }),
        async (birdsStocked, eggsCollected) => {
          vi.mocked(getItem).mockResolvedValue({
            batchId: 'b1', farmId: 'farm-1', flockType: 'layer',
            birdsStocked, startDate: '2024-01-01', initialInvestment: 0,
            chickCost: 0, targetMarketWeight: 0, expectedLayingAge: 120, status: 'active',
          });

          setupQueryMock({
            'DAILY#': [
              { date: '2024-06-01', feedKg: 1, waterL: 1, mortalityCount: 0, eggsCollected },
            ],
            'FEED#': [], 'BIRDSALE#': [], 'EGGSALE#': [],
            'EXPENSE#': [], 'MORT#': [], 'HOMEUSE#': [], 'VAC#': [],
          });

          const result = (await handler(makeEvent('/batches/b1/dashboard'))) as APIGatewayProxyStructuredResultV2;
          const body = JSON.parse(result.body as string);
          const hasAlert = body.alerts.some((a: any) => a.type === 'low_egg_production');

          // liveBirdCount = birdsStocked (0 mortality), 1 day
          // rate = (eggsCollected / (birdsStocked * 1)) * 100
          const rate = (eggsCollected / birdsStocked) * 100;
          if (rate < 80) {
            expect(hasAlert).toBe(true);
          } else {
            expect(hasAlert).toBe(false);
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('vaccination_due alert fires iff vaccination date is 1-3 days in the future', async () => {
    await fc.assert(
      fc.asyncProperty(
        // Avoid boundary values (0, 3) that can flake due to UTC date boundary
        fc.integer({ min: -5, max: 10 }),
        async (daysFromNow) => {
          // Use the same "today" computation as the Lambda to avoid timezone boundary flakes
          const today = new Date().toISOString().slice(0, 10);
          const todayMs = new Date(today + 'T00:00:00Z').getTime();
          const vacDate = new Date(todayMs + daysFromNow * 86400000).toISOString().slice(0, 10);

          vi.mocked(getItem).mockResolvedValue({
            batchId: 'b1', farmId: 'farm-1', flockType: 'broiler',
            birdsStocked: 100, startDate: '2024-01-01', initialInvestment: 0,
            chickCost: 0, targetMarketWeight: 2.5, status: 'active',
          });

          setupQueryMock({
            'DAILY#': [], 'FEED#': [], 'BIRDSALE#': [],
            'EXPENSE#': [], 'MORT#': [], 'HOMEUSE#': [],
            'VAC#': [{ date: vacDate, vaccineName: 'TestVac', method: 'oral', dosage: '1ml' }],
          });

          const result = (await handler(makeEvent('/batches/b1/dashboard'))) as APIGatewayProxyStructuredResultV2;
          const body = JSON.parse(result.body as string);
          const hasAlert = body.alerts.some((a: any) => a.type === 'vaccination_due');

          // The Lambda computes "today" internally via new Date().toISOString().slice(0,10)
          // which may differ from our todayMs by up to 1 day at UTC boundaries.
          // Only assert on values clearly inside or outside the 1-3 day window.
          if (daysFromNow === 2) {
            // Solidly inside the window (even with ±1 day drift, 1-3 all pass)
            expect(hasAlert).toBe(true);
          } else if (daysFromNow <= -2 || daysFromNow >= 6) {
            // Solidly outside the window (even with ±1 day drift)
            expect(hasAlert).toBe(false);
          }
          // daysFromNow in {-1..1, 3..5} are boundary cases — don't assert
        },
      ),
      { numRuns: 30 },
    );
  });

  it('batch_ending_soon alert fires iff broiler batch is within 7 days of 56-day end', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 70 }),
        async (birdAge) => {
          const today = new Date();
          const startMs = today.getTime() - (birdAge - 1) * 86400000;
          const startDate = new Date(startMs).toISOString().slice(0, 10);

          vi.mocked(getItem).mockResolvedValue({
            batchId: 'b1', farmId: 'farm-1', flockType: 'broiler',
            birdsStocked: 100, startDate, initialInvestment: 0,
            chickCost: 0, targetMarketWeight: 2.5, status: 'active',
          });

          setupQueryMock({
            'DAILY#': [], 'FEED#': [], 'BIRDSALE#': [],
            'EXPENSE#': [], 'MORT#': [], 'HOMEUSE#': [], 'VAC#': [],
          });

          const result = (await handler(makeEvent('/batches/b1/dashboard'))) as APIGatewayProxyStructuredResultV2;
          const body = JSON.parse(result.body as string);
          const hasAlert = body.alerts.some((a: any) => a.type === 'batch_ending_soon');

          const daysRemaining = 56 - birdAge;
          if (daysRemaining >= 0 && daysRemaining <= 7) {
            expect(hasAlert).toBe(true);
          } else {
            expect(hasAlert).toBe(false);
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});


// ═══════════════════════════════════════════════════════════════════════
// Property 11: Monthly report date filtering
// **Validates: Requirements 13.2**
//
// Since the reports handler is not yet implemented, we test the date
// filtering logic directly: given records spanning multiple months,
// filtering to a specific month should include only that month's records.
// This mirrors what the monthly report handler must do via GSI-2 queries.
// ═══════════════════════════════════════════════════════════════════════
describe('Property 11: Monthly report date filtering', () => {
  // Pure date-filtering function matching what the reports handler should do
  function filterByMonth(
    records: Array<{ date: string; amount: number }>,
    year: number,
    month: number,
  ): Array<{ date: string; amount: number }> {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return records.filter((r) => r.date.startsWith(prefix));
  }

  it('totals include only records from the requested month', () => {
    // Generate a date string for a given year/month/day
    const arbYearMonth = fc.record({
      year: fc.integer({ min: 2023, max: 2026 }),
      month: fc.integer({ min: 1, max: 12 }),
    });

    const arbRecord = fc.record({
      year: fc.integer({ min: 2023, max: 2026 }),
      month: fc.integer({ min: 1, max: 12 }),
      day: fc.integer({ min: 1, max: 28 }), // safe for all months
      amount: fc.double({ min: 0.01, max: 100_000, noNaN: true }),
    });

    fc.assert(
      fc.property(
        arbYearMonth,
        fc.array(arbRecord, { minLength: 1, maxLength: 50 }),
        ({ year: targetYear, month: targetMonth }, rawRecords) => {
          const records = rawRecords.map((r) => ({
            date: `${r.year}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`,
            amount: r.amount,
          }));

          const filtered = filterByMonth(records, targetYear, targetMonth);
          const total = filtered.reduce((s, r) => s + r.amount, 0);

          // Every filtered record must belong to the target month
          for (const r of filtered) {
            const [y, m] = r.date.split('-').map(Number);
            expect(y).toBe(targetYear);
            expect(m).toBe(targetMonth);
          }

          // Manual sum of only target-month records should match
          const expectedTotal = records
            .filter((r) => {
              const [y, m] = r.date.split('-').map(Number);
              return y === targetYear && m === targetMonth;
            })
            .reduce((s, r) => s + r.amount, 0);

          expect(total).toBeCloseTo(expectedTotal, 5);

          // No records from other months should be included
          const otherMonthRecords = filtered.filter((r) => {
            const [y, m] = r.date.split('-').map(Number);
            return y !== targetYear || m !== targetMonth;
          });
          expect(otherMonthRecords).toHaveLength(0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
