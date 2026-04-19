/**
 * Returns the bird age in days between startDate and entryDate (inclusive of day 1).
 * Day 1 is the startDate itself.
 */
export function calculateBirdAge(startDate: string, entryDate: string): number {
  const start = new Date(startDate + 'T00:00:00Z');
  const entry = new Date(entryDate + 'T00:00:00Z');
  const diffMs = entry.getTime() - start.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  return diffDays + 1; // inclusive of day 1
}

/** Returns quantity × unitPrice. */
export function calculateTotal(quantity: number, unitPrice: number): number {
  return quantity * unitPrice;
}

/** Returns mortality rate as a percentage, or null if birdsStocked is 0. */
export function calculateMortalityRate(
  totalMortality: number,
  birdsStocked: number,
): number | null {
  if (birdsStocked === 0) return null;
  return (totalMortality / birdsStocked) * 100;
}

/** Returns birdsStocked minus totalMortality. */
export function calculateLiveBirdCount(birdsStocked: number, totalMortality: number): number {
  return birdsStocked - totalMortality;
}

/** Returns liveBirdCount minus totalSold minus totalHomeUse. */
export function calculateRemainingStock(
  liveBirdCount: number,
  totalSold: number,
  totalHomeUse: number,
): number {
  return liveBirdCount - totalSold - totalHomeUse;
}

/**
 * Splits profit using the 50/30/20 rule:
 * - 50% reinvestment
 * - 30% emergency reserve
 * - 20% parents' salary
 */
export function calculateProfitAllocation(profit: number): {
  reinvestment: number;
  emergencyReserve: number;
  parentsSalary: number;
} {
  return {
    reinvestment: profit * 0.5,
    emergencyReserve: profit * 0.3,
    parentsSalary: profit * 0.2,
  };
}

/**
 * Feed Conversion Ratio = totalFeedKg / (survivingBirds × targetWeight).
 * Returns null if survivingBirds or targetWeight is 0.
 */
export function calculateFCR(
  totalFeedKg: number,
  survivingBirds: number,
  targetWeight: number,
): number | null {
  if (survivingBirds === 0 || targetWeight === 0) return null;
  return totalFeedKg / (survivingBirds * targetWeight);
}

/**
 * Egg production rate = (totalEggs / (liveBirds × daysWithEntries)) × 100.
 * Returns null if liveBirds or daysWithEntries is 0.
 */
export function calculateEggProductionRate(
  totalEggs: number,
  liveBirds: number,
  daysWithEntries: number,
): number | null {
  if (liveBirds === 0 || daysWithEntries === 0) return null;
  return (totalEggs / (liveBirds * daysWithEntries)) * 100;
}

/**
 * Returns the number of whole weeks between two dates (YYYY-MM-DD).
 * Non-negative; if toDate < fromDate, returns 0.
 */
export function weeksBetween(fromDate: string, toDate: string): number {
  const from = new Date(fromDate + 'T00:00:00Z');
  const to = new Date(toDate + 'T00:00:00Z');
  const diffMs = to.getTime() - from.getTime();
  if (diffMs <= 0) return 0;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24 * 7));
}

export interface BirdAdditionForAge {
  date: string;              // placement date YYYY-MM-DD
  quantity: number;          // positive integer
  ageAtPlacementWeeks: number; // age when placed
}

/**
 * Weighted average flock age in weeks, computed as:
 *   Σ(quantity_i × (weeksSincePlacement_i + ageAtPlacement_i)) / Σ(quantity_i)
 *
 * Returns null if the list is empty or total quantity is 0.
 * asOfDate defaults to today if not provided.
 */
export function calculateWeightedAverageFlockAge(
  additions: BirdAdditionForAge[],
  asOfDate?: string,
): number | null {
  if (!additions || additions.length === 0) return null;

  const today = asOfDate ?? new Date().toISOString().slice(0, 10);
  let weightedSum = 0;
  let totalQty = 0;

  for (const a of additions) {
    if (a.quantity <= 0) continue;
    const weeksSince = weeksBetween(a.date, today);
    const currentAge = weeksSince + a.ageAtPlacementWeeks;
    weightedSum += a.quantity * currentAge;
    totalQty += a.quantity;
  }

  if (totalQty === 0) return null;
  return weightedSum / totalQty;
}
