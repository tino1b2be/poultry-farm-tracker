import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { calculateTotal, calculateBirdAge } from './calculations';

// Helper: generate a valid YYYY-MM-DD date string from a Date object
function toDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// Helper: arbitrary date within a reasonable range
const arbDate = fc.date({ min: new Date('2020-01-01'), max: new Date('2030-12-31') });

// Feature: poultry-farm-tracker
// Property 1: Auto-calculated totals are multiplication of inputs
// **Validates: Requirements 4.2, 5.2, 6.2**
describe('Property 1: Auto-calculated totals are multiplication of inputs', () => {
  it('totalCost equals quantity × unitPrice for feed purchases', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 100_000, noNaN: true }),
        fc.double({ min: 0.01, max: 100_000, noNaN: true }),
        (quantity, unitPrice) => {
          const result = calculateTotal(quantity, unitPrice);
          expect(result).toBeCloseTo(quantity * unitPrice, 5);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('totalRevenue equals quantitySold × pricePerBird for bird sales', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000 }),
        fc.double({ min: 0.01, max: 100_000, noNaN: true }),
        (quantitySold, pricePerBird) => {
          const result = calculateTotal(quantitySold, pricePerBird);
          expect(result).toBeCloseTo(quantitySold * pricePerBird, 5);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('totalRevenue equals cratesSold × pricePerCrate for egg sales', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 100_000, noNaN: true }),
        fc.double({ min: 0.01, max: 100_000, noNaN: true }),
        (cratesSold, pricePerCrate) => {
          const result = calculateTotal(cratesSold, pricePerCrate);
          expect(result).toBeCloseTo(cratesSold * pricePerCrate, 5);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Feature: poultry-farm-tracker
// Property 3: Bird age calculation
// **Validates: Requirements 2.4, 3.2, 15.3**
describe('Property 3: Bird age calculation', () => {
  it('birdAge equals daysBetween(startDate, entryDate) + 1 when entry >= start', () => {
    fc.assert(
      fc.property(
        arbDate,
        fc.integer({ min: 0, max: 3650 }),
        (startDate, daysOffset) => {
          const entryDate = new Date(startDate.getTime() + daysOffset * 24 * 60 * 60 * 1000);
          // Ensure entryDate doesn't exceed our range
          if (entryDate > new Date('2030-12-31')) return;

          const startStr = toDateString(startDate);
          const entryStr = toDateString(entryDate);

          const result = calculateBirdAge(startStr, entryStr);
          // Bird age is inclusive of day 1: day 0 offset = age 1
          expect(result).toBe(daysOffset + 1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('birdAge returns value <= 0 when entry < start (rejection/invalid)', () => {
    fc.assert(
      fc.property(
        arbDate,
        fc.integer({ min: 1, max: 3650 }),
        (startDate, daysBefore) => {
          const entryDate = new Date(startDate.getTime() - daysBefore * 24 * 60 * 60 * 1000);
          // Ensure entryDate doesn't go below our range
          if (entryDate < new Date('2020-01-01')) return;

          const startStr = toDateString(startDate);
          const entryStr = toDateString(entryDate);

          const result = calculateBirdAge(startStr, entryStr);
          // When entry < start, the age should be <= 0 (invalid)
          expect(result).toBeLessThanOrEqual(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});


// ═══════════════════════════════════════════════════════════════════
// Property tests for calculateWeightedAverageFlockAge (layers-houses-model)
// ═══════════════════════════════════════════════════════════════════

import { calculateWeightedAverageFlockAge, weeksBetween } from './calculations';

const arbWeeksBetweenDates = fc.tuple(
  fc.date({ min: new Date('2020-01-01'), max: new Date('2025-12-31') }),
  fc.integer({ min: 0, max: 520 }), // 0..10 years in weeks
);

describe('Property: weeksBetween is monotonic and non-negative', () => {
  it('never returns negative', () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date('2020-01-01'), max: new Date('2025-12-31') }),
        fc.date({ min: new Date('2020-01-01'), max: new Date('2025-12-31') }),
        (a, b) => {
          const da = a.toISOString().slice(0, 10);
          const db = b.toISOString().slice(0, 10);
          expect(weeksBetween(da, db)).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('is non-decreasing as toDate increases', () => {
    fc.assert(
      fc.property(arbWeeksBetweenDates, fc.integer({ min: 0, max: 365 }), (tuple, extraDays) => {
        const [fromDate, weeks] = tuple;
        const from = fromDate.toISOString().slice(0, 10);
        const mid = new Date(fromDate.getTime() + weeks * 7 * 86400_000).toISOString().slice(0, 10);
        const later = new Date(fromDate.getTime() + (weeks * 7 + extraDays) * 86400_000)
          .toISOString()
          .slice(0, 10);
        expect(weeksBetween(from, later)).toBeGreaterThanOrEqual(weeksBetween(from, mid));
      }),
      { numRuns: 100 },
    );
  });
});

describe('Property: calculateWeightedAverageFlockAge invariants', () => {
  const arbAddition = fc.record({
    date: fc
      .date({ min: new Date('2023-01-01'), max: new Date('2024-12-31') })
      .map((d) => d.toISOString().slice(0, 10)),
    quantity: fc.integer({ min: 1, max: 10_000 }),
    ageAtPlacementWeeks: fc.integer({ min: 0, max: 80 }),
  });

  it('result is >= minimum of current ages across additions', () => {
    fc.assert(
      fc.property(fc.array(arbAddition, { minLength: 1, maxLength: 20 }), (additions) => {
        const asOf = '2025-06-01';
        const avg = calculateWeightedAverageFlockAge(additions, asOf);
        if (avg === null) return;
        const currentAges = additions.map(
          (a) => weeksBetween(a.date, asOf) + a.ageAtPlacementWeeks,
        );
        const minAge = Math.min(...currentAges);
        // Weighted average must be >= minimum individual age (tolerance for floats)
        expect(avg).toBeGreaterThanOrEqual(minAge - 0.001);
      }),
      { numRuns: 100 },
    );
  });

  it('result is <= maximum of current ages across additions', () => {
    fc.assert(
      fc.property(fc.array(arbAddition, { minLength: 1, maxLength: 20 }), (additions) => {
        const asOf = '2025-06-01';
        const avg = calculateWeightedAverageFlockAge(additions, asOf);
        if (avg === null) return;
        const currentAges = additions.map(
          (a) => weeksBetween(a.date, asOf) + a.ageAtPlacementWeeks,
        );
        const maxAge = Math.max(...currentAges);
        expect(avg).toBeLessThanOrEqual(maxAge + 0.001);
      }),
      { numRuns: 100 },
    );
  });

  it('returns null for empty array', () => {
    expect(calculateWeightedAverageFlockAge([], '2025-01-01')).toBeNull();
  });

  it('is age-at-placement when asOfDate equals placement (single addition)', () => {
    fc.assert(
      fc.property(arbAddition, (a) => {
        const avg = calculateWeightedAverageFlockAge([a], a.date);
        expect(avg).toBe(a.ageAtPlacementWeeks);
      }),
      { numRuns: 50 },
    );
  });

  it('is unchanged if a zero-quantity addition is appended', () => {
    fc.assert(
      fc.property(
        fc.array(arbAddition, { minLength: 1, maxLength: 10 }),
        arbAddition,
        (additions, extra) => {
          const asOf = '2025-06-01';
          const baseline = calculateWeightedAverageFlockAge(additions, asOf);
          const withZero = calculateWeightedAverageFlockAge(
            [...additions, { ...extra, quantity: 0 }],
            asOf,
          );
          if (baseline === null) expect(withZero).toBeNull();
          else expect(withZero).toBeCloseTo(baseline, 6);
        },
      ),
      { numRuns: 100 },
    );
  });
});
