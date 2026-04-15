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
