import { describe, it, expect } from 'vitest';
import {
  calculateBirdAge,
  calculateTotal,
  calculateMortalityRate,
  calculateLiveBirdCount,
  calculateRemainingStock,
  calculateProfitAllocation,
  calculateFCR,
  calculateEggProductionRate,
} from './calculations';

describe('calculateBirdAge', () => {
  it('returns 1 when startDate equals entryDate', () => {
    expect(calculateBirdAge('2024-01-01', '2024-01-01')).toBe(1);
  });

  it('returns correct age for a known range', () => {
    expect(calculateBirdAge('2024-01-01', '2024-01-10')).toBe(10);
  });

  it('handles month boundaries', () => {
    expect(calculateBirdAge('2024-01-30', '2024-02-01')).toBe(3);
  });
});

describe('calculateTotal', () => {
  it('multiplies quantity by unitPrice', () => {
    expect(calculateTotal(10, 5)).toBe(50);
  });

  it('returns 0 when quantity is 0', () => {
    expect(calculateTotal(0, 100)).toBe(0);
  });
});

describe('calculateMortalityRate', () => {
  it('returns percentage', () => {
    expect(calculateMortalityRate(5, 100)).toBe(5);
  });

  it('returns null when birdsStocked is 0', () => {
    expect(calculateMortalityRate(5, 0)).toBeNull();
  });
});

describe('calculateLiveBirdCount', () => {
  it('subtracts mortality from stocked', () => {
    expect(calculateLiveBirdCount(100, 10)).toBe(90);
  });
});

describe('calculateRemainingStock', () => {
  it('subtracts sold and home use from live count', () => {
    expect(calculateRemainingStock(90, 20, 5)).toBe(65);
  });
});

describe('calculateProfitAllocation', () => {
  it('splits profit 50/30/20', () => {
    const result = calculateProfitAllocation(1000);
    expect(result.reinvestment).toBe(500);
    expect(result.emergencyReserve).toBe(300);
    expect(result.parentsSalary).toBe(200);
  });

  it('handles zero profit', () => {
    const result = calculateProfitAllocation(0);
    expect(result.reinvestment).toBe(0);
    expect(result.emergencyReserve).toBe(0);
    expect(result.parentsSalary).toBe(0);
  });
});

describe('calculateFCR', () => {
  it('returns feed / (birds × weight)', () => {
    expect(calculateFCR(100, 50, 2)).toBe(1);
  });

  it('returns null when survivingBirds is 0', () => {
    expect(calculateFCR(100, 0, 2)).toBeNull();
  });

  it('returns null when targetWeight is 0', () => {
    expect(calculateFCR(100, 50, 0)).toBeNull();
  });
});

describe('calculateEggProductionRate', () => {
  it('returns percentage', () => {
    expect(calculateEggProductionRate(80, 100, 1)).toBe(80);
  });

  it('returns null when liveBirds is 0', () => {
    expect(calculateEggProductionRate(80, 0, 1)).toBeNull();
  });

  it('returns null when daysWithEntries is 0', () => {
    expect(calculateEggProductionRate(80, 100, 0)).toBeNull();
  });
});

describe('weeksBetween', () => {
  it('returns 0 when dates are equal', async () => {
    const { weeksBetween } = await import('./calculations');
    expect(weeksBetween('2024-01-01', '2024-01-01')).toBe(0);
  });

  it('returns 1 after 7 days', async () => {
    const { weeksBetween } = await import('./calculations');
    expect(weeksBetween('2024-01-01', '2024-01-08')).toBe(1);
  });

  it('returns 0 for partial weeks (< 7 days)', async () => {
    const { weeksBetween } = await import('./calculations');
    expect(weeksBetween('2024-01-01', '2024-01-07')).toBe(0);
  });

  it('returns 0 when toDate is before fromDate', async () => {
    const { weeksBetween } = await import('./calculations');
    expect(weeksBetween('2024-01-10', '2024-01-01')).toBe(0);
  });

  it('returns 4 after 28 days', async () => {
    const { weeksBetween } = await import('./calculations');
    expect(weeksBetween('2024-01-01', '2024-01-29')).toBe(4);
  });
});

describe('calculateWeightedAverageFlockAge', () => {
  it('returns null for empty additions', async () => {
    const { calculateWeightedAverageFlockAge } = await import('./calculations');
    expect(calculateWeightedAverageFlockAge([], '2024-06-01')).toBeNull();
  });

  it('returns null when all quantities are zero', async () => {
    const { calculateWeightedAverageFlockAge } = await import('./calculations');
    expect(
      calculateWeightedAverageFlockAge(
        [{ date: '2024-01-01', quantity: 0, ageAtPlacementWeeks: 18 }],
        '2024-06-01',
      ),
    ).toBeNull();
  });

  it('returns placement age when asOfDate equals placement date', async () => {
    const { calculateWeightedAverageFlockAge } = await import('./calculations');
    const result = calculateWeightedAverageFlockAge(
      [{ date: '2024-01-01', quantity: 100, ageAtPlacementWeeks: 18 }],
      '2024-01-01',
    );
    expect(result).toBe(18);
  });

  it('adds weeks elapsed to placement age for a single addition', async () => {
    const { calculateWeightedAverageFlockAge } = await import('./calculations');
    // 4 weeks after placement, placed at 18 weeks → now 22 weeks
    const result = calculateWeightedAverageFlockAge(
      [{ date: '2024-01-01', quantity: 100, ageAtPlacementWeeks: 18 }],
      '2024-01-29',
    );
    expect(result).toBe(22);
  });

  it('computes weighted average across multiple additions', async () => {
    const { calculateWeightedAverageFlockAge } = await import('./calculations');
    // 100 birds placed 2024-01-01 at 18w → 4 weeks later = 22w
    // 50 birds placed 2024-01-15 at 16w → 2 weeks later = 18w
    // Weighted: (100×22 + 50×18) / 150 = (2200 + 900) / 150 = 20.666...
    const result = calculateWeightedAverageFlockAge(
      [
        { date: '2024-01-01', quantity: 100, ageAtPlacementWeeks: 18 },
        { date: '2024-01-15', quantity: 50, ageAtPlacementWeeks: 16 },
      ],
      '2024-01-29',
    );
    expect(result).toBeCloseTo(20.6667, 3);
  });

  it('ignores additions with zero quantity', async () => {
    const { calculateWeightedAverageFlockAge } = await import('./calculations');
    const result = calculateWeightedAverageFlockAge(
      [
        { date: '2024-01-01', quantity: 100, ageAtPlacementWeeks: 18 },
        { date: '2024-01-15', quantity: 0, ageAtPlacementWeeks: 16 },
      ],
      '2024-01-01',
    );
    expect(result).toBe(18);
  });
});
