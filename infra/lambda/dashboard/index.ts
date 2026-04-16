import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, query, getItem } from '../shared/db';
import {
  calculateBirdAge,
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

    const batchMatch = path.match(/^\/batches\/([^/]+)\/dashboard$/);
    if (!batchMatch || method !== 'GET') {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    const batchId = batchMatch[1];
    return handleGetDashboard(farmId, batchId);
  } catch (err) {
    console.error('dashboard error:', err);
    return serverError('Internal server error');
  }
};

async function handleGetDashboard(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  // Fetch batch metadata
  const batch = await getItem(farmPK(farmId), SK.batch(batchId));
  if (!batch) {
    return notFound('BATCH_NOT_FOUND', `Batch ${batchId} not found`);
  }

  const pk = batchPK(farmId, batchId);
  const flockType = batch.flockType as string;
  const birdsStocked = (batch.birdsStocked as number) ?? 0;
  const startDate = batch.startDate as string;
  const initialInvestment = (batch.initialInvestment as number) ?? 0;
  const chickCost = (batch.chickCost as number) ?? 0;
  const targetMarketWeight = (batch.targetMarketWeight as number) ?? 0;

  // Query all record types in parallel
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

  // ── Core metrics ──────────────────────────────────────────────────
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

  // ── Financial metrics ─────────────────────────────────────────────
  const totalInvestment = initialInvestment + chickCost + totalFeedCost + totalOtherExpenses;
  const roi = totalInvestment === 0 ? null : round2((profitOrLoss / totalInvestment) * 100);
  const costPerBird = birdsStocked === 0 ? null : round2(totalCosts / birdsStocked);
  const revenuePerBirdSold = totalBirdsSold === 0 ? null : round2(totalSalesRevenue / totalBirdsSold);
  const profitPerBirdSold = totalBirdsSold === 0 ? null : round2(profitOrLoss / totalBirdsSold);

  const financial = { totalInvestment: round2(totalInvestment), roi, costPerBird, revenuePerBirdSold, profitPerBirdSold };

  // ── Broiler KPIs ──────────────────────────────────────────────────
  let broilerKpis: Record<string, unknown> | null = null;
  if (flockType === 'broiler') {
    const today = new Date().toISOString().slice(0, 10);
    const birdAge = calculateBirdAge(startDate, today);
    const daysRemaining = Math.max(0, 56 - birdAge);
    const fcr = calculateFCR(totalFeedKg, liveBirdCount, targetMarketWeight);

    // Projected revenue: remaining stock × average price per bird (or 0 if no sales)
    const avgPricePerBird = totalBirdsSold > 0 ? totalBirdSalesRevenue / totalBirdsSold : 0;
    const projectedRevenue = round2(remainingStock * avgPricePerBird);

    // Retail vs wholesale mix
    const retailCount = birdSales.filter((s) => (s.quantitySold as number) < 10).reduce((sum, s) => sum + ((s.quantitySold as number) ?? 0), 0);
    const wholesaleCount = totalBirdsSold - retailCount;
    const retailWholesaleMix = {
      retail: totalBirdsSold === 0 ? 0 : round2((retailCount / totalBirdsSold) * 100),
      wholesale: totalBirdsSold === 0 ? 0 : round2((wholesaleCount / totalBirdsSold) * 100),
    };

    // Cost breakdown
    const medicationCost = expenses.filter((e) => e.category === 'medication').reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
    const otherCost = totalOtherExpenses - medicationCost;
    const costBreakdown = {
      chicks: round2(chickCost),
      feed: round2(totalFeedCost),
      medication: round2(medicationCost),
      other: round2(otherCost),
    };

    broilerKpis = {
      fcr: fcr !== null ? round2(fcr) : null,
      daysRemaining,
      projectedRevenue,
      retailWholesaleMix,
      costBreakdown,
    };
  }

  // ── Layer KPIs ────────────────────────────────────────────────────
  let layerKpis: Record<string, unknown> | null = null;
  if (flockType === 'layer') {
    const totalEggs = dailyEntries.reduce((s, e) => s + ((e.eggsCollected as number) ?? 0), 0);
    const daysWithEntries = dailyEntries.length;
    const eggProductionRate = calculateEggProductionRate(totalEggs, liveBirdCount, daysWithEntries);
    const eggsPerBirdPerDay = liveBirdCount === 0 || daysWithEntries === 0
      ? null
      : round2(totalEggs / (liveBirdCount * daysWithEntries));
    const eggRevenueFeedCostRatio = totalFeedCost === 0
      ? null
      : round2(totalEggSalesRevenue / totalFeedCost);
    const cratesPerDayAvg = daysWithEntries === 0
      ? null
      : round2(totalEggs / 30 / daysWithEntries); // 30 eggs per crate

    layerKpis = {
      eggProductionRate: eggProductionRate !== null ? round2(eggProductionRate) : null,
      eggsPerBirdPerDay,
      eggRevenueFeedCostRatio,
      cratesPerDayAvg,
    };
  }

  // ── Profit allocation ─────────────────────────────────────────────
  const alloc = calculateProfitAllocation(Math.max(0, profitOrLoss));
  const profitAllocationResult = {
    reinvestment: round2(alloc.reinvestment),
    emergencyReserve: round2(alloc.emergencyReserve),
    parentsSalary: round2(alloc.parentsSalary),
  };

  // ── Trends ────────────────────────────────────────────────────────
  const sortedDaily = [...dailyEntries].sort((a, b) =>
    (a.date as string).localeCompare(b.date as string),
  );

  const dailyFeed = sortedDaily.map((e) => ({
    date: e.date as string,
    feedKg: (e.feedKg as number) ?? 0,
  }));

  const mortalityTrend = sortedDaily.map((e) => ({
    date: e.date as string,
    count: (e.mortalityCount as number) ?? 0,
  }));

  // Revenue vs expenses by date
  const revenueByDate = new Map<string, number>();
  const expenseByDate = new Map<string, number>();

  for (const s of birdSales) {
    const d = s.date as string;
    revenueByDate.set(d, (revenueByDate.get(d) ?? 0) + ((s.totalRevenue as number) ?? 0));
  }
  for (const s of eggSales) {
    const d = s.date as string;
    revenueByDate.set(d, (revenueByDate.get(d) ?? 0) + ((s.totalRevenue as number) ?? 0));
  }
  for (const f of feedPurchases) {
    const d = f.date as string;
    expenseByDate.set(d, (expenseByDate.get(d) ?? 0) + ((f.totalCost as number) ?? 0));
  }
  for (const e of expenses) {
    const d = e.date as string;
    expenseByDate.set(d, (expenseByDate.get(d) ?? 0) + ((e.amount as number) ?? 0));
  }

  const allDates = new Set([...revenueByDate.keys(), ...expenseByDate.keys()]);
  const revenueVsExpenses = [...allDates]
    .sort()
    .map((date) => ({
      date,
      revenue: round2(revenueByDate.get(date) ?? 0),
      expenses: round2(expenseByDate.get(date) ?? 0),
    }));

  // Cumulative profit/loss
  let cumulative = 0;
  const cumulativeProfitLoss = revenueVsExpenses.map((entry) => {
    cumulative += entry.revenue - entry.expenses;
    return { date: entry.date, value: round2(cumulative) };
  });

  // Egg production trend (layers)
  const eggProduction = flockType === 'layer'
    ? sortedDaily.map((e) => ({
        date: e.date as string,
        eggs: (e.eggsCollected as number) ?? 0,
      }))
    : [];

  const trends = { dailyFeed, mortalityTrend, revenueVsExpenses, cumulativeProfitLoss, eggProduction };

  // ── Alerts ────────────────────────────────────────────────────────
  const alerts = buildAlerts(
    sortedDaily,
    birdsStocked,
    flockType,
    startDate,
    liveBirdCount,
    vaccinations,
  );

  return success({
    batchId,
    flockType,
    core,
    financial,
    broilerKpis,
    layerKpis,
    profitAllocation: profitAllocationResult,
    trends,
    alerts,
  });
}

function buildAlerts(
  sortedDaily: Record<string, unknown>[],
  birdsStocked: number,
  flockType: string,
  startDate: string,
  liveBirdCount: number,
  vaccinations: Record<string, unknown>[],
): Array<{ type: string; message: string }> {
  const alerts: Array<{ type: string; message: string }> = [];
  const today = new Date().toISOString().slice(0, 10);

  // 1. Mortality rate > 5% in rolling 7-day window
  if (sortedDaily.length > 0 && birdsStocked > 0) {
    const last7Days = getLast7DayEntries(sortedDaily, today);
    const recentMortality = last7Days.reduce((s, e) => s + ((e.mortalityCount as number) ?? 0), 0);
    const recentRate = (recentMortality / birdsStocked) * 100;
    if (recentRate > 5) {
      alerts.push({
        type: 'high_mortality',
        message: `7-day rolling mortality rate is ${round2(recentRate)}%, exceeding the 5% threshold`,
      });
    }
  }

  // 2. Egg production < 80% (layers)
  if (flockType === 'layer' && sortedDaily.length > 0 && liveBirdCount > 0) {
    const totalEggs = sortedDaily.reduce((s, e) => s + ((e.eggsCollected as number) ?? 0), 0);
    const daysWithEntries = sortedDaily.length;
    const rate = (totalEggs / (liveBirdCount * daysWithEntries)) * 100;
    if (rate < 80) {
      alerts.push({
        type: 'low_egg_production',
        message: `Egg production rate is ${round2(rate)}%, below the 80% target`,
      });
    }
  }

  // 3. Vaccination due within 3 days
  if (vaccinations.length > 0) {
    const todayDate = new Date(today + 'T00:00:00Z');
    for (const vac of vaccinations) {
      const vacDate = new Date((vac.date as string) + 'T00:00:00Z');
      const diffDays = Math.ceil((vacDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays > 0 && diffDays <= 3) {
        alerts.push({
          type: 'vaccination_due',
          message: `Vaccination "${vac.vaccineName}" is due in ${diffDays} day(s)`,
        });
      }
    }
  }

  // 4. Broiler batch within 7 days of 56-day end
  if (flockType === 'broiler') {
    const birdAge = calculateBirdAge(startDate, today);
    const daysRemaining = 56 - birdAge;
    if (daysRemaining >= 0 && daysRemaining <= 7) {
      alerts.push({
        type: 'batch_ending_soon',
        message: `Broiler batch is ${daysRemaining} day(s) from the 56-day cycle end`,
      });
    }
  }

  return alerts;
}

function getLast7DayEntries(
  sortedDaily: Record<string, unknown>[],
  today: string,
): Record<string, unknown>[] {
  const todayDate = new Date(today + 'T00:00:00Z');
  const sevenDaysAgo = new Date(todayDate.getTime() - 7 * 24 * 60 * 60 * 1000);
  const cutoff = sevenDaysAgo.toISOString().slice(0, 10);
  return sortedDaily.filter((e) => {
    const d = e.date as string;
    return d > cutoff && d <= today;
  });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
