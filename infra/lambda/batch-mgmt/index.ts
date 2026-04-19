import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { farmPK, batchPK, SK, putItem, getItem, query, updateItem } from '../shared/db';
import { createBatchSchema } from '../shared/validation';
import { success, created, badRequest, unauthorized, forbidden, notFound, serverError } from '../shared/response';
import { calculateBirdAge } from '../shared/calculations';
import { randomUUID } from 'crypto';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    const method = event.requestContext.http.method;
    const path = event.rawPath;

    // Extract authenticated user
    let claims;
    try {
      claims = extractClaims(event);
    } catch {
      return unauthorized('Missing or invalid authentication');
    }

    // Look up user profile to get farmId
    const profile = await getUserProfile(claims.userId);
    if (!profile) {
      return forbidden('User is not associated with any farm');
    }

    const { farmId, userId } = profile;

    // POST /batches — create a new batch
    if (method === 'POST' && path === '/batches') {
      return handleCreateBatch(event, farmId, userId);
    }

    // GET /batches — list all batches for the farm
    if (method === 'GET' && path === '/batches') {
      return handleListBatches(farmId);
    }

    // PUT /batches/{id} — archive a batch
    const putMatch = path.match(/^\/batches\/([^/]+)$/);
    if (method === 'PUT' && putMatch) {
      const batchId = putMatch[1];
      return handleArchiveBatch(farmId, batchId);
    }

    // GET /batches/{id}/compare — compare batches
    const compareMatch = path.match(/^\/batches\/([^/]+)\/compare$/);
    if (method === 'GET' && compareMatch) {
      return handleCompareBatches(event, farmId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('batchMgmt error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateBatch(
  event: APIGatewayProxyEventV2,
  farmId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  // Parse and validate body
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  // Layers are now modeled as Houses — batches are broiler-only
  if (parsed.data.flockType === 'layer') {
    return badRequest(
      'VALIDATION_ERROR',
      'Layer flocks are managed as Houses, not Batches. Use POST /houses instead.',
    );
  }

  const {
    flockType,
    name: providedName,
    birdsStocked,
    startDate,
    initialInvestment,
    chickCost,
    targetMarketWeight,
    expectedLayingAge,
  } = parsed.data;

  const batchId = randomUUID();
  const now = new Date().toISOString();

  // Friendly batch name generation
  let name: string;
  if (providedName?.trim()) {
    name = providedName.trim();
  } else {
    const pluralType = flockType === 'broiler' ? 'Broilers' : 'Layers';
    // Query existing batches for this farm to determine suffix
    const existingBatches = await query(farmPK(farmId), 'BATCH#');
    const sameTypeDateCount = existingBatches.filter(
      (b) => b.flockType === flockType && b.startDate === startDate,
    ).length;
    const suffix = String.fromCharCode(65 + sameTypeDateCount);
    name = `${pluralType}-${startDate}-${suffix}`;
  }
  const today = now.slice(0, 10); // YYYY-MM-DD

  // Calculate bird age if start date is in the past or today
  let birdAge: number | null = null;
  if (startDate <= today) {
    birdAge = calculateBirdAge(startDate, today);
  }

  const batchRecord: Record<string, unknown> = {
    PK: farmPK(farmId),
    SK: SK.batch(batchId),
    batchId,
    farmId,
    flockType,
    name,
    birdsStocked,
    startDate,
    initialInvestment,
    chickCost,
    targetMarketWeight: targetMarketWeight ?? null,
    expectedLayingAge: expectedLayingAge ?? null,
    status: 'active',
    createdAt: now,
    createdBy: userId,
  };

  await putItem(batchRecord);

  // Build response (exclude DynamoDB keys)
  const response: Record<string, unknown> = {
    batchId,
    farmId,
    flockType,
    name,
    birdsStocked,
    startDate,
    initialInvestment,
    chickCost,
    targetMarketWeight: targetMarketWeight ?? null,
    expectedLayingAge: expectedLayingAge ?? null,
    status: 'active',
    createdAt: now,
    createdBy: userId,
  };

  if (birdAge !== null) {
    response.birdAge = birdAge;
  }

  return created(response);
}

async function handleListBatches(farmId: string): Promise<APIGatewayProxyResultV2> {
  const items = await query(farmPK(farmId), 'BATCH#');

  const active: Record<string, unknown>[] = [];
  const archived: Record<string, unknown>[] = [];

  for (const item of items) {
    const batch = {
      batchId: item.batchId,
      farmId: item.farmId,
      flockType: item.flockType,
      name: item.name,
      birdsStocked: item.birdsStocked,
      startDate: item.startDate,
      initialInvestment: item.initialInvestment,
      chickCost: item.chickCost,
      targetMarketWeight: item.targetMarketWeight ?? null,
      expectedLayingAge: item.expectedLayingAge ?? null,
      status: item.status,
      createdAt: item.createdAt,
      createdBy: item.createdBy,
    };

    if (item.status === 'archived') {
      archived.push(batch);
    } else {
      active.push(batch);
    }
  }

  return success({ active, archived });
}

async function handleArchiveBatch(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  // Verify batch exists
  const existing = await getItem(farmPK(farmId), SK.batch(batchId));
  if (!existing) {
    return notFound('BATCH_NOT_FOUND', `Batch ${batchId} not found`);
  }

  if (existing.status === 'archived') {
    return badRequest('ALREADY_ARCHIVED', 'Batch is already archived');
  }

  const updated = await updateItem(farmPK(farmId), SK.batch(batchId), {
    status: 'archived',
  });

  return success({
    batchId: updated?.batchId ?? batchId,
    farmId: updated?.farmId ?? farmId,
    status: 'archived',
  });
}

async function handleCompareBatches(
  event: APIGatewayProxyEventV2,
  farmId: string,
): Promise<APIGatewayProxyResultV2> {
  // Accept batch IDs from query parameter: ?batchIds=id1,id2,id3
  const batchIdsParam = event.queryStringParameters?.batchIds;
  if (!batchIdsParam) {
    return badRequest('MISSING_PARAM', 'batchIds query parameter is required');
  }

  const batchIds = batchIdsParam.split(',').map((id) => id.trim()).filter(Boolean);
  if (batchIds.length < 2) {
    return badRequest('INVALID_PARAM', 'At least 2 batch IDs are required for comparison');
  }

  // Fetch batch details and basic metrics for each batch
  const comparisons = await Promise.all(
    batchIds.map(async (batchId) => {
      const batch = await getItem(farmPK(farmId), SK.batch(batchId));
      if (!batch) {
        return { batchId, error: 'Batch not found' };
      }

      // Query associated records for basic metrics
      const pk = batchPK(farmId, batchId);
      const [dailyEntries, birdSales, feedPurchases, expenses, mortalityRecords, homeUseRecords] =
        await Promise.all([
          query(pk, 'DAILY#'),
          query(pk, 'BIRDSALE#'),
          query(pk, 'FEED#'),
          query(pk, 'EXPENSE#'),
          query(pk, 'MORT#'),
          query(pk, 'HOMEUSE#'),
        ]);

      // Compute core metrics
      const birdsStocked = (batch.birdsStocked as number) || 0;
      const totalMortality = dailyEntries.reduce(
        (sum, e) => sum + ((e.mortalityCount as number) || 0),
        0,
      );
      const liveBirdCount = birdsStocked - totalMortality;
      const totalBirdsSold = birdSales.reduce(
        (sum, s) => sum + ((s.quantitySold as number) || 0),
        0,
      );
      const totalHomeUseBirds = homeUseRecords
        .filter((h) => h.type === 'bird')
        .reduce((sum, h) => sum + ((h.quantity as number) || 0), 0);
      const remainingStock = liveBirdCount - totalBirdsSold - totalHomeUseBirds;
      const totalSalesRevenue = birdSales.reduce(
        (sum, s) => sum + ((s.totalRevenue as number) || 0),
        0,
      );
      const totalFeedCost = feedPurchases.reduce(
        (sum, f) => sum + ((f.totalCost as number) || 0),
        0,
      );
      const totalOtherExpenses = expenses.reduce(
        (sum, e) => sum + ((e.amount as number) || 0),
        0,
      );
      const totalCosts = totalFeedCost + totalOtherExpenses;
      const profitOrLoss = totalSalesRevenue - totalCosts;
      const totalFeedKg = dailyEntries.reduce(
        (sum, e) => sum + ((e.feedKg as number) || 0),
        0,
      );
      const mortalityRate = birdsStocked > 0 ? (totalMortality / birdsStocked) * 100 : 0;

      return {
        batchId,
        name: batch.name,
        flockType: batch.flockType,
        startDate: batch.startDate,
        status: batch.status,
        birdsStocked,
        metrics: {
          liveBirdCount,
          totalMortality,
          mortalityRate,
          totalBirdsSold,
          remainingStock,
          totalSalesRevenue,
          totalFeedCost,
          totalOtherExpenses,
          totalCosts,
          profitOrLoss,
          totalFeedKg,
        },
      };
    }),
  );

  return success({ comparisons });
}
