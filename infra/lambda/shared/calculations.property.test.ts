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
