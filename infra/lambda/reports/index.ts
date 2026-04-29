import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, housePK, farmPK, SK, query, getItem } from '../shared/db';
import {
  calculateLiveBirdCount,
  calculateMortalityRate,
  calculateRemainingStock,
  calculateProfitAllocation,
  calculateFCR,
  calculateEggProductionRate,
} from '../shared/calculations';
import { success, badRequest, unauthorized, forbidden, notFound, serverError } from '../shared/response';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    const method = event.requestContext.http.method;
    const path = event.rawPath;

    let claims;
    try {
      claims = extractClaims(event);
    } catch {
      return unauthorized('Missing or invalid authentication');
    }

    const profile = await getUserProfile(claims.userId);
    if (!profile) {
      return forbidden('User is not associated with any farm');
    }

    const { farmId } = profile;

    // GET /batches/{batchId}/report
    const batchReportMatch = path.match(/^\/batches\/([^/]+)\/report$/);
    if (batchReportMatch && method === 'GET') {
      return handleBatchReport(farmId, batchReportMatch[1]);
    }

    // GET /farms/monthly-report
    if (path === '/farms/monthly-report' && method === 'GET') {
      const qs = event.queryStringParameters ?? {};
      return handleMonthlyReport(farmId, qs.month, qs.year);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('reports error:', err);
    return serverError('Internal server error');
  }
};

// ── Batch Report ────────────────────────────────────────────────────
// Returns the same metrics as the dashboard for the complete batch lifecycle.
async function handleBatchReport(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const batch = await getItem(farmPK(farmId), SK.batch(batchId));
  if (!batch) {
    return notFound('BATCH_NOT_FOUND', `Batch ${batchId} not found`);
  }

  const pk = batchPK(farmId, batchId);
  const flockType = batch.flockType as string;
  const birdsStocked = (batch.birdsStocked as number) ?? 0;
  const initialInvestment = (batch.initialInvestment as number) ?? 0;
  const chickCost = (batch.chickCost as number) ?? 0;
  const targetMarketWeight = (batch.targetMarketWeight as number) ?? 0;

  const [dailyEntries, feedPurchases, birdSales, eggSales, expenses, mortalityDetails, homeUseRecords, vaccinations] =
    await Promise.all([
      query(pk, 'DAILY#'),
      query(pk, 'FEED#'),
      query(pk, 'BIRDSALE#'),
      query(pk, 'EGGSALE#'),
      query(pk, 'EXPENSE#'),
      query(pk, 'MORT#'),
      query(pk, 'HOMEUSE#'),
      query(pk, 'VAC#'),
    ]);

  const metrics = computeBatchMetrics({
    flockType,
    birdsStocked,
    initialInvestment,
    chickCost,
    targetMarketWeight,
    dailyEntries,
    feedPurchases,
    birdSales,
    eggSales,
    expenses,
    homeUseRecords,
  });

  return success({
    batchId,
    batchName: batch.name,
    flockType,
    status: batch.status,
    startDate: batch.startDate,
    ...metrics,
  });
}

// ── Monthly Report ──────────────────────────────────────────────────
// Queries GSI-2 for all record types within the given month, computes totals.
// Also queries all active layer houses for house-level records.
async function handleMonthlyReport(
  farmId: string,
  month?: string,
  year?: string,
): Promise<APIGatewayProxyResultV2> {
  if (!month || !year) {
    return badRequest('MISSING_PARAMS', 'month and year query parameters are required');
  }

  const m = parseInt(month, 10);
  const y = parseInt(year, 10);
  if (isNaN(m) || isNaN(y) || m < 1 || m > 12 || y < 2000) {
    return badRequest('INVALID_PARAMS', 'month must be 1-12 and year must be >= 2000');
  }

  const monthStr = String(m).padStart(2, '0');
  const datePrefix = `${y}-${monthStr}`;

  const gsi2pk = farmPK(farmId);

  // Query batch records via GSI-2
  const [dailyEntries, feedPurchases, birdSales, eggSales, expenses, mortalityDetails, homeUseRecords] =
    await Promise.all([
      query(gsi2pk, `DAILY#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `FEED#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `BIRDSALE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `EGGSALE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `EXPENSE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `MORT#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `HOMEUSE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
    ]);

  // Query house records via GSI-2 (H-prefixed SK)
  const [houseDailyEntries, houseFeedPurchases, houseEggSales, houseBirdSales, houseExpenses, houseHomeUse] =
    await Promise.all([
      query(gsi2pk, `HDAILY#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `HFEED#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `HEGGSALE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `HBIRDSALE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `HEXPENSE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
      query(gsi2pk, `HHOMEUSE#${datePrefix}`, 'GSI2', 'GSI2PK', 'GSI2SK'),
    ]);

  const totalRecords =
    dailyEntries.length + feedPurchases.length + birdSales.length + eggSales.length +
    expenses.length + mortalityDetails.length + homeUseRecords.length +
    houseDailyEntries.length + houseFeedPurchases.length + houseEggSales.length +
    houseBirdSales.length + houseExpenses.length + houseHomeUse.length;

  if (totalRecords === 0) {
    return success({ message: 'No records found for the selected period', month: m, year: y });
  }

  // ── Batch aggregation ──────────────────────────────────────────────
  const totalFeedKg = dailyEntries.reduce((s, e) => s + ((e.feedKg as number) ?? 0), 0);
  const totalWaterL = dailyEntries.reduce((s, e) => s + ((e.waterL as number) ?? 0), 0);
  const totalMortality = dailyEntries.reduce((s, e) => s + ((e.mortalityCount as number) ?? 0), 0);
  const totalEggsCollected = dailyEntries.reduce((s, e) => s + ((e.eggsCollected as number) ?? 0), 0);
  const totalBirdsSold = birdSales.reduce((s, e) => s + ((e.quantitySold as number) ?? 0), 0);
  const totalBirdSalesRevenue = birdSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
  const totalEggSalesRevenue = eggSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
  const totalFeedCost = feedPurchases.reduce((s, e) => s + ((e.totalCost as number) ?? 0), 0);
  const totalOtherExpenses = expenses.reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
  const totalMortalityFromDetails = mortalityDetails.reduce((s, e) => s + ((e.numberDead as number) ?? 0), 0);
  const homeUseMarketValue = homeUseRecords.reduce((s, r) => s + ((r.marketValue as number) ?? 0), 0);

  // ── House aggregation ──────────────────────────────────────────────
  const houseFeedKg = houseDailyEntries.reduce((s, e) => s + ((e.feedKg as number) ?? 0), 0);
  const houseWaterL = houseDailyEntries.reduce((s, e) => s + ((e.waterL as number) ?? 0), 0);
  const houseMortality = houseDailyEntries.reduce((s, e) => s + ((e.mortalityCount as number) ?? 0), 0);
  const houseEggsCollected = houseDailyEntries.reduce((s, e) => s + ((e.eggsCollected as number) ?? 0), 0);
  const houseEggsBroken = houseDailyEntries.reduce((s, e) => s + ((e.eggsBroken as number) ?? 0), 0);
  const houseEggSalesRevenue = houseEggSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
  const houseBirdSalesRevenue = houseBirdSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
  const houseFeedCost = houseFeedPurchases.reduce((s, e) => s + ((e.totalCost as number) ?? 0), 0);
  const houseOtherExpenses = houseExpenses.reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
  const houseHomeUseValue = houseHomeUse.reduce((s, r) => s + ((r.marketValue as number) ?? 0), 0);

  // ── Combined totals ────────────────────────────────────────────────
  const combinedFeedKg = totalFeedKg + houseFeedKg;
  const combinedWaterL = totalWaterL + houseWaterL;
  const combinedMortality = totalMortality + houseMortality;
  const combinedEggsCollected = totalEggsCollected + houseEggsCollected;
  const combinedSalesRevenue = totalBirdSalesRevenue + totalEggSalesRevenue + houseEggSalesRevenue + houseBirdSalesRevenue;
  const combinedFeedCost = totalFeedCost + houseFeedCost;
  const combinedOtherExpenses = totalOtherExpenses + houseOtherExpenses;
  const combinedCosts = combinedFeedCost + combinedOtherExpenses;
  const combinedProfitOrLoss = combinedSalesRevenue - combinedCosts;
  const combinedHomeUseValue = homeUseMarketValue + houseHomeUseValue;

  return success({
    month: m,
    year: y,
    period: `${y}-${monthStr}`,
    // Combined totals
    totalFeedKg: round2(combinedFeedKg),
    totalWaterL: round2(combinedWaterL),
    totalMortality: combinedMortality,
    totalMortalityFromDetails: totalMortalityFromDetails,
    totalBirdsSold,
    totalEggsCollected: combinedEggsCollected,
    eggsBroken: houseEggsBroken,
    totalBirdSalesRevenue: round2(totalBirdSalesRevenue + houseBirdSalesRevenue),
    totalEggSalesRevenue: round2(totalEggSalesRevenue + houseEggSalesRevenue),
    totalSalesRevenue: round2(combinedSalesRevenue),
    totalFeedCost: round2(combinedFeedCost),
    totalOtherExpenses: round2(combinedOtherExpenses),
    totalCosts: round2(combinedCosts),
    profitOrLoss: round2(combinedProfitOrLoss),
    homeUseMarketValue: round2(combinedHomeUseValue),
    // Breakdown by type
    broilers: {
      feedKg: round2(totalFeedKg),
      waterL: round2(totalWaterL),
      mortality: totalMortality,
      birdsSold: totalBirdsSold,
      salesRevenue: round2(totalBirdSalesRevenue + totalEggSalesRevenue),
      feedCost: round2(totalFeedCost),
      otherExpenses: round2(totalOtherExpenses),
    },
    layers: {
      feedKg: round2(houseFeedKg),
      waterL: round2(houseWaterL),
      mortality: houseMortality,
      eggsCollected: houseEggsCollected,
      eggsBroken: houseEggsBroken,
      salesRevenue: round2(houseEggSalesRevenue + houseBirdSalesRevenue),
      feedCost: round2(houseFeedCost),
      otherExpenses: round2(houseOtherExpenses),
    },
  });
}

// ── Shared metric computation ───────────────────────────────────────
interface BatchMetricInput {
  flockType: string;
  birdsStocked: number;
  initialInvestment: number;
  chickCost: number;
  targetMarketWeight: number;
  dailyEntries: Record<string, unknown>[];
  feedPurchases: Record<string, unknown>[];
  birdSales: Record<string, unknown>[];
  eggSales: Record<string, unknown>[];
  expenses: Record<string, unknown>[];
  homeUseRecords: Record<string, unknown>[];
}

function computeBatchMetrics(input: BatchMetricInput) {
  const {
    flockType,
    birdsStocked,
    initialInvestment,
    chickCost,
    targetMarketWeight,
    dailyEntries,
    feedPurchases,
    birdSales,
    eggSales,
    expenses,
    homeUseRecords,
  } = input;

  // Core metrics
  const totalMortality = dailyEntries.reduce((s, e) => s + ((e.mortalityCount as number) ?? 0), 0);
  const liveBirdCount = calculateLiveBirdCount(birdsStocked, totalMortality);
  const mortalityRate = birdsStocked === 0 ? 0 : (calculateMortalityRate(totalMortality, birdsStocked) ?? 0);

  const totalFeedKg = dailyEntries.reduce((s, e) => s + ((e.feedKg as number) ?? 0), 0);
  const totalWaterL = dailyEntries.reduce((s, e) => s + ((e.waterL as number) ?? 0), 0);

  const totalBirdsSold = birdSales.reduce((s, e) => s + ((e.quantitySold as number) ?? 0), 0);
  const totalHomeUseBirds = homeUseRecords
    .filter((r) => r.type === 'bird')
    .reduce((s, r) => s + ((r.quantity as number) ?? 0), 0);
  const remainingStock = calculateRemainingStock(liveBirdCount, totalBirdsSold, totalHomeUseBirds);

  const totalBirdSalesRevenue = birdSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
  const totalEggSalesRevenue = eggSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
  const totalSalesRevenue = totalBirdSalesRevenue + totalEggSalesRevenue;

  const totalFeedCost = feedPurchases.reduce((s, e) => s + ((e.totalCost as number) ?? 0), 0);
  const totalOtherExpenses = expenses.reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
  const totalCosts = totalFeedCost + totalOtherExpenses;
  const profitOrLoss = totalSalesRevenue - totalCosts;

  const homeUseMarketValue = homeUseRecords.reduce((s, r) => s + ((r.marketValue as number) ?? 0), 0);

  const core = {
    liveBirdCount,
    totalMortality,
    mortalityRate: round2(mortalityRate),
    totalFeedKg: round2(totalFeedKg),
    totalWaterL: round2(totalWaterL),
    totalBirdsSold,
    remainingStock,
    totalSalesRevenue: round2(totalSalesRevenue),
    totalFeedCost: round2(totalFeedCost),
    totalOtherExpenses: round2(totalOtherExpenses),
    totalCosts: round2(totalCosts),
    profitOrLoss: round2(profitOrLoss),
    homeUseMarketValue: round2(homeUseMarketValue),
  };

  // Financial metrics
  const totalInvestment = initialInvestment + chickCost + totalFeedCost + totalOtherExpenses;
  const roi = totalInvestment === 0 ? null : round2((profitOrLoss / totalInvestment) * 100);
  const costPerBird = birdsStocked === 0 ? null : round2(totalCosts / birdsStocked);
  const revenuePerBirdSold = totalBirdsSold === 0 ? null : round2(totalSalesRevenue / totalBirdsSold);
  const profitPerBirdSold = totalBirdsSold === 0 ? null : round2(profitOrLoss / totalBirdsSold);

  const financial = { totalInvestment: round2(totalInvestment), roi, costPerBird, revenuePerBirdSold, profitPerBirdSold };

  // Broiler KPIs
  let broilerKpis: Record<string, unknown> | null = null;
  if (flockType === 'broiler') {
    const fcr = calculateFCR(totalFeedKg, liveBirdCount, targetMarketWeight);
    const avgPricePerBird = totalBirdsSold > 0 ? totalBirdSalesRevenue / totalBirdsSold : 0;
    const projectedRevenue = round2(remainingStock * avgPricePerBird);

    const retailCount = birdSales
      .filter((s) => (s.quantitySold as number) < 10)
      .reduce((sum, s) => sum + ((s.quantitySold as number) ?? 0), 0);
    const wholesaleCount = totalBirdsSold - retailCount;
    const retailWholesaleMix = {
      retail: totalBirdsSold === 0 ? 0 : round2((retailCount / totalBirdsSold) * 100),
      wholesale: totalBirdsSold === 0 ? 0 : round2((wholesaleCount / totalBirdsSold) * 100),
    };

    const medicationCost = expenses
      .filter((e) => e.category === 'medication')
      .reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
    const otherCost = totalOtherExpenses - medicationCost;
    const costBreakdown = {
      chicks: round2(chickCost),
      feed: round2(totalFeedCost),
      medication: round2(medicationCost),
      other: round2(otherCost),
    };

    broilerKpis = { fcr: fcr !== null ? round2(fcr) : null, projectedRevenue, retailWholesaleMix, costBreakdown };
  }

  // Layer KPIs
  let layerKpis: Record<string, unknown> | null = null;
  if (flockType === 'layer') {
    const totalEggs = dailyEntries.reduce((s, e) => s + ((e.eggsCollected as number) ?? 0), 0);
    const daysWithEntries = dailyEntries.length;
    const eggProductionRate = calculateEggProductionRate(totalEggs, liveBirdCount, daysWithEntries);
    const eggsPerBirdPerDay =
      liveBirdCount === 0 || daysWithEntries === 0
        ? null
        : round2(totalEggs / (liveBirdCount * daysWithEntries));
    const eggRevenueFeedCostRatio = totalFeedCost === 0 ? null : round2(totalEggSalesRevenue / totalFeedCost);
    const cratesPerDayAvg = daysWithEntries === 0 ? null : round2(totalEggs / 30 / daysWithEntries);

    layerKpis = {
      eggProductionRate: eggProductionRate !== null ? round2(eggProductionRate) : null,
      eggsPerBirdPerDay,
      eggRevenueFeedCostRatio,
      cratesPerDayAvg,
    };
  }

  // Profit allocation
  const alloc = calculateProfitAllocation(Math.max(0, profitOrLoss));
  const profitAllocation = {
    reinvestment: round2(alloc.reinvestment),
    emergencyReserve: round2(alloc.emergencyReserve),
    parentsSalary: round2(alloc.parentsSalary),
  };

  return { core, financial, broilerKpis, layerKpis, profitAllocation };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
