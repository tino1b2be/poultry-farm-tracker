import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, housePK, farmPK, SK, query, getItem } from '../shared/db';
import {
  calculateBirdAge,
  calculateLiveBirdCount,
  calculateMortalityRate,
  calculateRemainingStock,
  calculateProfitAllocation,
  calculateFCR,
  calculateWeightedAverageFlockAge,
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

    // Farm-wide dashboard route (must be checked before batch dashboard)
    if (path === '/farms/dashboard' && method === 'GET') {
      return handleGetFarmDashboard(farmId, event.queryStringParameters);
    }

    const houseMatch = path.match(/^\/houses\/([^/]+)\/dashboard$/);
    if (method === 'GET' && houseMatch) {
      return handleGetHouseDashboard(farmId, houseMatch[1]);
    }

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

async function handleGetFarmDashboard(
  farmId: string,
  queryParams: Record<string, string | undefined> | undefined,
): Promise<APIGatewayProxyResultV2> {
  const startDate = queryParams?.startDate ?? null;
  const endDate = queryParams?.endDate ?? null;

  // Validate date range
  if (startDate && endDate && startDate > endDate) {
    return badRequest('INVALID_DATE_RANGE', 'startDate must not be after endDate');
  }

  // Query all batches for the farm
  const allBatches = await query(farmPK(farmId), 'BATCH#');
  const activeBatches = allBatches.filter((b) => b.status === 'active');
  // Include all batches (active + archived) for financial aggregation so expenses
  // on archived batches are not silently excluded from farm totals
  const allActiveBatchesForFinancials = allBatches;

  // Query all houses for the farm, then filter to active
  const allHouses = await query(farmPK(farmId), 'HOUSE#');
  const activeHouses = allHouses.filter((h) => h.status === 'active');

  // Zero-value response helper
  const zeroResponse = () =>
    success({
      activeBatchCount: 0,
      activeHouseCount: 0,
      core: {
        totalLiveBirds: 0,
        totalMortality: 0,
        totalFeedKg: 0,
        totalWaterL: 0,
        totalBirdsSold: 0,
        totalRemainingStock: 0,
        totalSalesRevenue: 0,
        totalFeedCost: 0,
        totalOtherExpenses: 0,
        totalCosts: 0,
        totalProfitOrLoss: 0,
        totalHomeUseMarketValue: 0,
      },
      financial: {
        totalInvestment: 0,
        overallROI: null,
        overallCostPerBird: 0,
      },
      breakdown: {
        broilers: { liveBirds: 0, revenue: 0, costs: 0, profitOrLoss: 0 },
        layers: { liveBirds: 0, revenue: 0, costs: 0, profitOrLoss: 0 },
      },
      profitAllocation: {
        reinvestment: 0,
        emergencyReserve: 0,
        parentsSalary: 0,
      },
      trends: {
        dailyFeed: [],
        revenueVsExpenses: [],
        cumulativeProfitLoss: [],
      },
    });

  if (allActiveBatchesForFinancials.length === 0 && activeHouses.length === 0) {
    return zeroResponse();
  }

  // Date range filter helper
  const inRange = (date: string): boolean => {
    if (startDate && date < startDate) return false;
    if (endDate && date > endDate) return false;
    return true;
  };

  // For each batch (active + archived), query financial records for aggregation
  // Live bird counts only come from active batches
  const batchDataPromises = allActiveBatchesForFinancials.map(async (batch) => {
    const bId = batch.batchId as string;
    const pk = batchPK(farmId, bId);
    const isActive = (batch.status as string) === 'active';

    const [dailyEntries, feedPurchases, birdSales, eggSales, expenses, homeUseRecords] =
      await Promise.all([
        query(pk, 'DAILY#'),
        query(pk, 'FEED#'),
        query(pk, 'BIRDSALE#'),
        query(pk, 'EGGSALE#'),
        query(pk, 'EXPENSE#'),
        query(pk, 'HOMEUSE#'),
      ]);

    // Apply date range filter if provided
    const filteredDaily = dailyEntries.filter((e) => inRange(e.date as string));
    const filteredFeed = feedPurchases.filter((e) => inRange(e.date as string));
    const filteredBirdSales = birdSales.filter((e) => inRange(e.date as string));
    const filteredEggSales = eggSales.filter((e) => inRange(e.date as string));
    const filteredExpenses = expenses.filter((e) => inRange(e.date as string));
    const filteredHomeUse = homeUseRecords.filter((e) => inRange(e.date as string));

    const birdsStocked = (batch.birdsStocked as number) ?? 0;
    const initialInvestment = (batch.initialInvestment as number) ?? 0;
    const chickCost = (batch.chickCost as number) ?? 0;

    // Core metrics for this batch
    const totalMortality = filteredDaily.reduce((s, e) => s + ((e.mortalityCount as number) ?? 0), 0);
    // Only count live birds for active batches
    const liveBirdCount = isActive ? calculateLiveBirdCount(birdsStocked, totalMortality) : 0;
    const totalFeedKg = filteredDaily.reduce((s, e) => s + ((e.feedKg as number) ?? 0), 0);
    const totalWaterL = filteredDaily.reduce((s, e) => s + ((e.waterL as number) ?? 0), 0);
    const totalBirdsSold = filteredBirdSales.reduce((s, e) => s + ((e.quantitySold as number) ?? 0), 0);
    const totalHomeUseBirds = filteredHomeUse
      .filter((r) => r.type === 'bird')
      .reduce((s, r) => s + ((r.quantity as number) ?? 0), 0);
    const remainingStock = calculateRemainingStock(liveBirdCount, totalBirdsSold, totalHomeUseBirds);

    const totalBirdSalesRevenue = filteredBirdSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
    const totalEggSalesRevenue = filteredEggSales.reduce((s, e) => s + ((e.totalRevenue as number) ?? 0), 0);
    const totalSalesRevenue = totalBirdSalesRevenue + totalEggSalesRevenue;

    const totalFeedCost = filteredFeed.reduce((s, e) => s + ((e.totalCost as number) ?? 0), 0);
    const totalOtherExpenses = filteredExpenses.reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
    const totalCosts = totalFeedCost + totalOtherExpenses;
    const profitOrLoss = totalSalesRevenue - totalCosts;

    const homeUseMarketValue = filteredHomeUse.reduce((s, r) => s + ((r.marketValue as number) ?? 0), 0);

    return {
      birdsStocked,
      initialInvestment,
      chickCost,
      liveBirdCount,
      totalMortality,
      totalFeedKg,
      totalWaterL,
      totalBirdsSold,
      remainingStock,
      totalSalesRevenue,
      totalFeedCost,
      totalOtherExpenses,
      totalCosts,
      profitOrLoss,
      homeUseMarketValue,
      // Raw filtered records for trend computation
      filteredDaily,
      filteredFeed,
      filteredBirdSales,
      filteredEggSales,
      filteredExpenses,
    };
  });

  const batchResults = await Promise.all(batchDataPromises);

  // ── House data aggregation (layer operations) ───────────────────
  const houseDataPromises = activeHouses.map(async (house) => {
    const hId = house.houseId as string;
    const pk = housePK(farmId, hId);
    const [additions, dailies, eggSales, birdSales, feedPurchases, expenses, homeUse] =
      await Promise.all([
        query(pk, 'BIRDADD#'),
        query(pk, 'DAILY#'),
        query(pk, 'EGGSALE#'),
        query(pk, 'BIRDSALE#'),
        query(pk, 'FEED#'),
        query(pk, 'EXPENSE#'),
        query(pk, 'HOMEUSE#'),
      ]);

    const filteredAdditions = additions.filter((a) => inRange(a.date as string));
    const filteredDaily = dailies.filter((d) => inRange(d.date as string));
    const filteredEggSales = eggSales.filter((s) => inRange(s.date as string));
    const filteredBirdSales = birdSales.filter((s) => inRange(s.date as string));
    const filteredFeed = feedPurchases.filter((f) => inRange(f.date as string));
    const filteredExpenses = expenses.filter((e) => inRange(e.date as string));
    const filteredHomeUse = homeUse.filter((r) => inRange(r.date as string));

    const totalAdded = filteredAdditions.reduce((s, a) => s + ((a.quantity as number) ?? 0), 0);
    const totalMortality = filteredDaily.reduce((s, d) => s + ((d.mortalityCount as number) ?? 0), 0);
    const totalBirdsSold = filteredBirdSales.reduce((s, r) => s + ((r.quantitySold as number) ?? 0), 0);
    const totalHomeUseBirds = filteredHomeUse
      .filter((r) => r.type === 'bird')
      .reduce((s, r) => s + ((r.quantity as number) ?? 0), 0);
    const liveBirdCount = totalAdded - totalMortality - totalBirdsSold - totalHomeUseBirds;

    const totalFeedKg = filteredDaily.reduce((s, d) => s + ((d.feedKg as number) ?? 0), 0);
    const totalWaterL = filteredDaily.reduce((s, d) => s + ((d.waterL as number) ?? 0), 0);

    const totalEggSalesRevenue = filteredEggSales.reduce((s, r) => s + ((r.totalRevenue as number) ?? 0), 0);
    const totalBirdSalesRevenue = filteredBirdSales.reduce((s, r) => s + ((r.totalRevenue as number) ?? 0), 0);
    const totalSalesRevenue = totalEggSalesRevenue + totalBirdSalesRevenue;

    const totalBirdPurchaseCost = filteredAdditions.reduce((s, a) => s + ((a.totalCost as number) ?? 0), 0);
    const totalFeedCost = filteredFeed.reduce((s, f) => s + ((f.totalCost as number) ?? 0), 0);
    const totalOtherExpenses = filteredExpenses.reduce((s, e) => s + ((e.amount as number) ?? 0), 0);
    const totalCosts = totalBirdPurchaseCost + totalFeedCost + totalOtherExpenses;
    const profitOrLoss = totalSalesRevenue - totalCosts;

    const homeUseMarketValue = filteredHomeUse.reduce((s, r) => s + ((r.marketValue as number) ?? 0), 0);

    return {
      liveBirdCount,
      totalMortality,
      totalFeedKg,
      totalWaterL,
      totalBirdsSold,
      remainingStock: liveBirdCount, // no separate remaining notion for houses
      totalSalesRevenue,
      totalFeedCost,
      totalOtherExpenses: totalOtherExpenses,
      totalCosts,
      profitOrLoss,
      homeUseMarketValue,
      totalBirdPurchaseCost,
      totalAdded,
      filteredDaily,
      filteredFeed,
      filteredEggSales,
      filteredBirdSales,
      filteredExpenses,
    };
  });

  const houseResults = await Promise.all(houseDataPromises);

  // Aggregate core metrics across all batches
  let aggLiveBirds = 0;
  let aggMortality = 0;
  let aggFeedKg = 0;
  let aggWaterL = 0;
  let aggBirdsSold = 0;
  let aggRemainingStock = 0;
  let aggSalesRevenue = 0;
  let aggFeedCost = 0;
  let aggOtherExpenses = 0;
  let aggCosts = 0;
  let aggProfitOrLoss = 0;
  let aggHomeUseMarketValue = 0;
  let aggInvestment = 0;
  let aggBirdsStocked = 0;

  // Per-type breakdown (broilers vs layers)
  let broilerLive = 0, broilerRevenue = 0, broilerCosts = 0, broilerPnl = 0;
  let layerLive = 0, layerRevenue = 0, layerCosts = 0, layerPnl = 0;

  for (const b of batchResults) {
    aggLiveBirds += b.liveBirdCount;
    aggMortality += b.totalMortality;
    aggFeedKg += b.totalFeedKg;
    aggWaterL += b.totalWaterL;
    aggBirdsSold += b.totalBirdsSold;
    aggRemainingStock += b.remainingStock;
    aggSalesRevenue += b.totalSalesRevenue;
    aggFeedCost += b.totalFeedCost;
    aggOtherExpenses += b.totalOtherExpenses;
    aggCosts += b.totalCosts;
    aggProfitOrLoss += b.profitOrLoss;
    aggHomeUseMarketValue += b.homeUseMarketValue;
    aggInvestment += b.initialInvestment + b.chickCost + b.totalFeedCost + b.totalOtherExpenses;
    aggBirdsStocked += b.birdsStocked;

    broilerLive += b.liveBirdCount;
    broilerRevenue += b.totalSalesRevenue;
    broilerCosts += b.totalCosts;
    broilerPnl += b.profitOrLoss;
  }

  for (const h of houseResults) {
    aggLiveBirds += h.liveBirdCount;
    aggMortality += h.totalMortality;
    aggFeedKg += h.totalFeedKg;
    aggWaterL += h.totalWaterL;
    aggBirdsSold += h.totalBirdsSold;
    aggRemainingStock += h.remainingStock;
    aggSalesRevenue += h.totalSalesRevenue;
    aggFeedCost += h.totalFeedCost;
    aggOtherExpenses += h.totalOtherExpenses;
    aggCosts += h.totalCosts;
    aggProfitOrLoss += h.profitOrLoss;
    aggHomeUseMarketValue += h.homeUseMarketValue;
    // For houses, investment = bird purchase cost + feed + other expenses
    aggInvestment += h.totalBirdPurchaseCost + h.totalFeedCost + h.totalOtherExpenses;
    aggBirdsStocked += h.totalAdded;

    layerLive += h.liveBirdCount;
    layerRevenue += h.totalSalesRevenue;
    layerCosts += h.totalCosts;
    layerPnl += h.profitOrLoss;
  }

  const core = {
    totalLiveBirds: aggLiveBirds,
    totalMortality: aggMortality,
    totalFeedKg: round2(aggFeedKg),
    totalWaterL: round2(aggWaterL),
    totalBirdsSold: aggBirdsSold,
    totalRemainingStock: aggRemainingStock,
    totalSalesRevenue: round2(aggSalesRevenue),
    totalFeedCost: round2(aggFeedCost),
    totalOtherExpenses: round2(aggOtherExpenses),
    totalCosts: round2(aggCosts),
    totalProfitOrLoss: round2(aggProfitOrLoss),
    totalHomeUseMarketValue: round2(aggHomeUseMarketValue),
  };

  // Financial metrics
  const overallROI = aggInvestment === 0 ? null : round2((aggProfitOrLoss / aggInvestment) * 100);
  const overallCostPerBird = aggBirdsStocked === 0 ? 0 : round2(aggCosts / aggBirdsStocked);

  const financial = {
    totalInvestment: round2(aggInvestment),
    overallROI,
    overallCostPerBird,
  };

  // Merge trend data by date across all batches
  const feedByDate = new Map<string, number>();
  const revenueByDate = new Map<string, number>();
  const expenseByDate = new Map<string, number>();

  for (const b of batchResults) {
    for (const e of b.filteredDaily) {
      const d = e.date as string;
      feedByDate.set(d, (feedByDate.get(d) ?? 0) + ((e.feedKg as number) ?? 0));
    }
    for (const s of b.filteredBirdSales) {
      const d = s.date as string;
      revenueByDate.set(d, (revenueByDate.get(d) ?? 0) + ((s.totalRevenue as number) ?? 0));
    }
    for (const s of b.filteredEggSales) {
      const d = s.date as string;
      revenueByDate.set(d, (revenueByDate.get(d) ?? 0) + ((s.totalRevenue as number) ?? 0));
    }
    for (const f of b.filteredFeed) {
      const d = f.date as string;
      expenseByDate.set(d, (expenseByDate.get(d) ?? 0) + ((f.totalCost as number) ?? 0));
    }
    for (const e of b.filteredExpenses) {
      const d = e.date as string;
      expenseByDate.set(d, (expenseByDate.get(d) ?? 0) + ((e.amount as number) ?? 0));
    }
  }

  for (const h of houseResults) {
    for (const e of h.filteredDaily) {
      const d = e.date as string;
      feedByDate.set(d, (feedByDate.get(d) ?? 0) + ((e.feedKg as number) ?? 0));
    }
    for (const s of h.filteredEggSales) {
      const d = s.date as string;
      revenueByDate.set(d, (revenueByDate.get(d) ?? 0) + ((s.totalRevenue as number) ?? 0));
    }
    for (const s of h.filteredBirdSales) {
      const d = s.date as string;
      revenueByDate.set(d, (revenueByDate.get(d) ?? 0) + ((s.totalRevenue as number) ?? 0));
    }
    for (const f of h.filteredFeed) {
      const d = f.date as string;
      expenseByDate.set(d, (expenseByDate.get(d) ?? 0) + ((f.totalCost as number) ?? 0));
    }
    for (const e of h.filteredExpenses) {
      const d = e.date as string;
      expenseByDate.set(d, (expenseByDate.get(d) ?? 0) + ((e.amount as number) ?? 0));
    }
  }

  const dailyFeed = [...feedByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, feedKg]) => ({ date, feedKg: round2(feedKg) }));

  const allRevExpDates = new Set([...revenueByDate.keys(), ...expenseByDate.keys()]);
  const revenueVsExpenses = [...allRevExpDates]
    .sort()
    .map((date) => ({
      date,
      revenue: round2(revenueByDate.get(date) ?? 0),
      expenses: round2(expenseByDate.get(date) ?? 0),
    }));

  let cumulative = 0;
  const cumulativeProfitLoss = revenueVsExpenses.map((entry) => {
    cumulative += entry.revenue - entry.expenses;
    return { date: entry.date, value: round2(cumulative) };
  });

  const trends = { dailyFeed, revenueVsExpenses, cumulativeProfitLoss };

  // Profit allocation
  const alloc = calculateProfitAllocation(Math.max(0, aggProfitOrLoss));
  const profitAllocation = {
    reinvestment: round2(alloc.reinvestment),
    emergencyReserve: round2(alloc.emergencyReserve),
    parentsSalary: round2(alloc.parentsSalary),
  };

  return success({
    activeBatchCount: activeBatches.length,
    activeHouseCount: activeHouses.length,
    core,
    financial,
    breakdown: {
      broilers: {
        liveBirds: broilerLive,
        revenue: round2(broilerRevenue),
        costs: round2(broilerCosts),
        profitOrLoss: round2(broilerPnl),
      },
      layers: {
        liveBirds: layerLive,
        revenue: round2(layerRevenue),
        costs: round2(layerCosts),
        profitOrLoss: round2(layerPnl),
  // ── Upcoming laying alerts from active houses ────────────────────
  const LAYING_AGE_WEEKS_FARM = 20;
  const farmAlerts: Array<{ type: string; houseId: string; houseName: string; message: string }> = [];
  const todayFarm = new Date().toISOString().slice(0, 10);

  for (const house of activeHouses) {
    const hId = house.houseId as string;
    const pk = housePK(farmId, hId);
    const additions = await query(pk, 'BIRDADD#');
    for (const addition of additions) {
      const placementDate = addition.date as string;
      const ageAtPlacement = (addition.ageAtPlacementWeeks as number) ?? 0;
      const qty = (addition.quantity as number) ?? 0;
      if (qty === 0) continue;
      const weeksElapsed = Math.floor(
        (new Date(todayFarm + 'T00:00:00Z').getTime() - new Date(placementDate + 'T00:00:00Z').getTime())
        / (1000 * 60 * 60 * 24 * 7)
      );
      const currentAgeWeeks = ageAtPlacement + weeksElapsed;
      const weeksUntilLaying = LAYING_AGE_WEEKS_FARM - currentAgeWeeks;
      if (weeksUntilLaying > 0 && weeksUntilLaying <= 4) {
        farmAlerts.push({
          type: 'flock_approaching_lay',
          houseId: hId,
          houseName: house.name as string,
          message: `${qty} pullets in "${house.name}" expected to start laying in ~${Math.round(weeksUntilLaying * 7)} days`,
        });
      }
    }
  }

  return success({
    activeBatchCount: activeBatches.length,
    activeHouseCount: activeHouses.length,
    core,
    financial,
    breakdown: {
      broilers: {
        liveBirds: broilerLive,
        revenue: round2(broilerRevenue),
        costs: round2(broilerCosts),
        profitOrLoss: round2(broilerPnl),
      },
      layers: {
        liveBirds: layerLive,
        revenue: round2(layerRevenue),
        costs: round2(layerCosts),
        profitOrLoss: round2(layerPnl),
      },
    },
    profitAllocation,
    trends,
    alerts: farmAlerts,
  });
}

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

  // Layers are Houses now; defensive guard in case old data exists
  if (flockType === 'layer') {
    return badRequest(
      'VALIDATION_ERROR',
      'Layer batches are no longer supported. View the corresponding house dashboard instead.',
    );
  }

  const birdsStocked = (batch.birdsStocked as number) ?? 0;
  const startDate = batch.startDate as string;
  const initialInvestment = (batch.initialInvestment as number) ?? 0;
  const chickCost = (batch.chickCost as number) ?? 0;
  const targetMarketWeight = (batch.targetMarketWeight as number) ?? 0;

  // Query all record types in parallel (no egg sales — broilers only)
  const [dailyEntries, feedPurchases, birdSales, expenses, mortalityDetails, homeUseRecords, vaccinations] =
    await Promise.all([
      query(pk, 'DAILY#'),
      query(pk, 'FEED#'),
      query(pk, 'BIRDSALE#'),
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
  const totalSalesRevenue = totalBirdSalesRevenue;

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

  // Egg production trend — broilers have no eggs
  const eggProduction: Array<{ date: string; eggs: number }> = [];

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

  // 2. Egg production alert — moved to house dashboard, no longer in batch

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


// ═══════════════════════════════════════════════════════════════════
// House (Layer) Dashboard
// ═══════════════════════════════════════════════════════════════════

async function handleGetHouseDashboard(
  farmId: string,
  houseId: string,
): Promise<APIGatewayProxyResultV2> {
  const house = await getItem(farmPK(farmId), SK.house(houseId));
  if (!house) {
    return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);
  }

  const pk = housePK(farmId, houseId);
  const [
    additions,
    dailyEntries,
    eggSales,
    birdSales,
    feedPurchases,
    expenses,
    homeUse,
  ] = await Promise.all([
    query(pk, 'BIRDADD#'),
    query(pk, 'DAILY#'),
    query(pk, 'EGGSALE#'),
    query(pk, 'BIRDSALE#'),
    query(pk, 'FEED#'),
    query(pk, 'EXPENSE#'),
    query(pk, 'HOMEUSE#'),
  ]);

  // ── Core metrics ──────────────────────────────────────────────────
  const totalAdditions = additions.reduce((s, a) => s + ((a.quantity as number) ?? 0), 0);
  const totalMortality = dailyEntries.reduce(
    (s, d) => s + ((d.mortalityCount as number) ?? 0),
    0,
  );
  const totalBirdsSold = birdSales.reduce(
    (s, r) => s + ((r.quantitySold as number) ?? 0),
    0,
  );
  const totalHomeUseBirds = homeUse
    .filter((r) => r.type === 'bird')
    .reduce((s, r) => s + ((r.quantity as number) ?? 0), 0);

  const liveBirdCount = totalAdditions - totalMortality - totalBirdsSold - totalHomeUseBirds;
  const mortalityRate = totalAdditions === 0
    ? null
    : (totalMortality / totalAdditions) * 100;

  // Weighted average flock age
  const avgAgeInput = additions.map((a) => ({
    date: a.date as string,
    quantity: (a.quantity as number) ?? 0,
    ageAtPlacementWeeks: (a.ageAtPlacementWeeks as number) ?? 0,
  }));
  const weightedAverageFlockAgeWeeks = calculateWeightedAverageFlockAge(avgAgeInput);

  // Time-bucketed totals for eggs and feed
  const today = new Date().toISOString().slice(0, 10);
  const startOfToday = today;
  const startOfWeek = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  const startOfMonth = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);

  const eggsIn = (since: string) =>
    dailyEntries
      .filter((d) => (d.date as string) >= since)
      .reduce((s, d) => s + ((d.eggsCollected as number) ?? 0), 0);

  const feedIn = (since: string) =>
    dailyEntries
      .filter((d) => (d.date as string) >= since)
      .reduce((s, d) => s + ((d.feedKg as number) ?? 0), 0);

  const totalEggsCollected = {
    today: eggsIn(startOfToday),
    week: eggsIn(startOfWeek),
    month: eggsIn(startOfMonth),
    allTime: dailyEntries.reduce((s, d) => s + ((d.eggsCollected as number) ?? 0), 0),
  };

  const totalFeedKg = {
    today: feedIn(startOfToday),
    week: feedIn(startOfWeek),
    month: feedIn(startOfMonth),
    allTime: dailyEntries.reduce((s, d) => s + ((d.feedKg as number) ?? 0), 0),
  };

  // ── Revenue, costs, profit ───────────────────────────────────────
  const totalEggRevenue = eggSales.reduce(
    (s, r) => s + ((r.totalRevenue as number) ?? 0),
    0,
  );
  const totalBirdRevenue = birdSales.reduce(
    (s, r) => s + ((r.totalRevenue as number) ?? 0),
    0,
  );
  const totalRevenue = totalEggRevenue + totalBirdRevenue;

  const totalBirdPurchaseCost = additions.reduce(
    (s, a) => s + ((a.totalCost as number) ?? 0),
    0,
  );
  const totalFeedCost = feedPurchases.reduce(
    (s, f) => s + ((f.totalCost as number) ?? 0),
    0,
  );
  const totalOtherExpenses = expenses.reduce(
    (s, e) => s + ((e.amount as number) ?? 0),
    0,
  );
  const totalCosts = totalBirdPurchaseCost + totalFeedCost + totalOtherExpenses;
  const netProfitOrLoss = totalRevenue - totalCosts;

  // ── Egg production trend (for chart) ─────────────────────────────
  const sortedDaily = [...dailyEntries].sort((a, b) =>
    (a.date as string).localeCompare(b.date as string),
  );
  const eggProductionTrend = sortedDaily.map((d) => ({
    date: d.date as string,
    eggs: (d.eggsCollected as number) ?? 0,
  }));

  // ── Hen-day production KPI ────────────────────────────────────────
  // Distinguish producing birds (ageAtPlacement >= 18 weeks, now >= 20 weeks old)
  // from pre-lay pullets (placed at 18 weeks but not yet 20 weeks old)
  const LAYING_AGE_WEEKS = 20;
  const producingBirds = additions.reduce((sum, a) => {
    const placementDate = a.date as string;
    const ageAtPlacement = (a.ageAtPlacementWeeks as number) ?? 0;
    const qty = (a.quantity as number) ?? 0;
    // Compute current age of this cohort
    const weeksElapsed = Math.floor(
      (new Date(today + 'T00:00:00Z').getTime() - new Date(placementDate + 'T00:00:00Z').getTime())
      / (1000 * 60 * 60 * 24 * 7)
    );
    const currentAgeWeeks = ageAtPlacement + weeksElapsed;
    return currentAgeWeeks >= LAYING_AGE_WEEKS ? sum + qty : sum;
  }, 0);

  // Mortality reduces producing birds proportionally (simplified: deduct from total)
  const producingBirdsAlive = Math.max(0, producingBirds - totalMortality);

  // Hen-day production = eggs collected / producing birds alive (last 7 days for recency)
  const last7DaysEntries = sortedDaily.filter((d) => (d.date as string) >= startOfWeek);
  const last7DaysEggs = last7DaysEntries.reduce((s, d) => s + ((d.eggsCollected as number) ?? 0), 0);
  const henDayProduction = producingBirdsAlive > 0 && last7DaysEntries.length > 0
    ? round2((last7DaysEggs / (producingBirdsAlive * last7DaysEntries.length)) * 100)
    : null;

  // ── "New flock laying in X days" alert ───────────────────────────
  const alerts: Array<{ type: string; message: string }> = [];

  // High mortality alert (>5% in last 7 days)
  const last7Mortality = last7DaysEntries.reduce((s, d) => s + ((d.mortalityCount as number) ?? 0), 0);
  if (totalAdditions > 0 && (last7Mortality / totalAdditions) * 100 > 5) {
    alerts.push({
      type: 'high_mortality',
      message: `7-day mortality rate is ${round2((last7Mortality / totalAdditions) * 100)}%, exceeding the 5% threshold`,
    });
  }

  // Pre-lay cohort approaching laying age
  for (const addition of additions) {
    const placementDate = addition.date as string;
    const ageAtPlacement = (addition.ageAtPlacementWeeks as number) ?? 0;
    const qty = (addition.quantity as number) ?? 0;
    if (qty === 0) continue;
    const weeksElapsed = Math.floor(
      (new Date(today + 'T00:00:00Z').getTime() - new Date(placementDate + 'T00:00:00Z').getTime())
      / (1000 * 60 * 60 * 24 * 7)
    );
    const currentAgeWeeks = ageAtPlacement + weeksElapsed;
    const weeksUntilLaying = LAYING_AGE_WEEKS - currentAgeWeeks;
    if (weeksUntilLaying > 0 && weeksUntilLaying <= 4) {
      const daysUntilLaying = Math.max(0, (LAYING_AGE_WEEKS - currentAgeWeeks) * 7 - (
        (new Date(today + 'T00:00:00Z').getTime() - new Date(placementDate + 'T00:00:00Z').getTime())
        % (1000 * 60 * 60 * 24 * 7)
      ) / (1000 * 60 * 60 * 24));
      alerts.push({
        type: 'flock_approaching_lay',
        message: `${qty} pullets (placed ${placementDate}) expected to start laying in ~${Math.round(weeksUntilLaying * 7)} days`,
      });
    }
  }

  // Low hen-day production alert (<70%)
  if (henDayProduction !== null && henDayProduction < 70) {
    alerts.push({
      type: 'low_production',
      message: `Hen-day production is ${henDayProduction}% over the last 7 days — below the 70% threshold`,
    });
  }

  // Molting status
  const isMolting = (house.isMolting as boolean) ?? false;
  const moltStartDate = (house.moltStartDate as string) ?? null;
  const moltEndDate = (house.moltEndDate as string) ?? null;

  return success({
    houseId,
    farmId,
    name: house.name,
    isDefault: house.isDefault ?? false,
    isMolting,
    moltStartDate,
    moltEndDate,
    core: {
      liveBirdCount,
      producingBirds: producingBirdsAlive,
      preLayBirds: Math.max(0, liveBirdCount - producingBirdsAlive),
      weightedAverageFlockAgeWeeks: weightedAverageFlockAgeWeeks !== null
        ? round2(weightedAverageFlockAgeWeeks)
        : null,
      totalMortality,
      mortalityRate: mortalityRate !== null ? round2(mortalityRate) : null,
      henDayProduction,
      totalEggsCollected,
      totalFeedKg: {
        today: round2(totalFeedKg.today),
        week: round2(totalFeedKg.week),
        month: round2(totalFeedKg.month),
        allTime: round2(totalFeedKg.allTime),
      },
    },
    financial: {
      totalEggRevenue: round2(totalEggRevenue),
      totalBirdRevenue: round2(totalBirdRevenue),
      totalRevenue: round2(totalRevenue),
      totalBirdPurchaseCost: round2(totalBirdPurchaseCost),
      totalFeedCost: round2(totalFeedCost),
      totalOtherExpenses: round2(totalOtherExpenses),
      totalCosts: round2(totalCosts),
      netProfitOrLoss: round2(netProfitOrLoss),
    },
    trends: {
      eggProduction: eggProductionTrend,
    },
    alerts,
  });
}
