import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, putItem, getItem, query } from '../shared/db';
import { dailyEntrySchema } from '../shared/validation';
import { success, badRequest, unauthorized, forbidden, notFound, serverError } from '../shared/response';
import { calculateBirdAge } from '../shared/calculations';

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

    // GET /batches/{batchId}/daily/{date} — get single daily entry
    const singleMatch = path.match(/^\/batches\/([^/]+)\/daily\/(\d{4}-\d{2}-\d{2})$/);
    if (method === 'GET' && singleMatch) {
      const batchId = singleMatch[1];
      const date = singleMatch[2];
      return handleGetDailyEntry(farmId, batchId, date);
    }

    // POST /batches/{batchId}/daily — create/update daily entry
    const batchMatch = path.match(/^\/batches\/([^/]+)\/daily$/);
    if (method === 'POST' && batchMatch) {
      const batchId = batchMatch[1];
      return handleCreateDailyEntry(event, farmId, batchId, userId);
    }

    // GET /batches/{batchId}/daily — list daily entries
    if (method === 'GET' && batchMatch) {
      const batchId = batchMatch[1];
      return handleListDailyEntries(farmId, batchId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('dailyEntry error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateDailyEntry(
  event: APIGatewayProxyEventV2,
  farmId: string,
  batchId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  // Parse and validate body
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = dailyEntrySchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { date, feedKg, waterL, mortalityCount, eggsCollected, notes } = parsed.data;

  // Look up the batch to get startDate and flockType
  const batch = await getItem(farmPK(farmId), SK.batch(batchId));
  if (!batch) {
    return notFound('BATCH_NOT_FOUND', `Batch ${batchId} not found`);
  }

  // Enforce eggsCollected only for layer batches
  if (batch.flockType !== 'layer' && eggsCollected != null && eggsCollected > 0) {
    return badRequest('VALIDATION_ERROR', 'eggsCollected is only allowed for layer batches');
  }

  // Calculate bird age
  const birdAge = calculateBirdAge(batch.startDate as string, date);

  const now = new Date().toISOString();
  const pk = batchPK(farmId, batchId);
  const sk = SK.daily(date);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    GSI2PK: farmPK(farmId),
    GSI2SK: `DAILY#${date}`,
    batchId,
    date,
    birdAge,
    feedKg,
    waterL,
    mortalityCount,
    eggsCollected: batch.flockType === 'layer' ? (eggsCollected ?? 0) : null,
    notes: notes ?? null,
    createdBy: userId,
    updatedAt: now,
  };

  // Upsert: putItem with same PK+SK overwrites
  await putItem(record);

  return success({
    batchId,
    date,
    birdAge,
    feedKg,
    waterL,
    mortalityCount,
    eggsCollected: batch.flockType === 'layer' ? (eggsCollected ?? 0) : null,
    notes: notes ?? null,
    createdBy: userId,
    updatedAt: now,
  });
}

async function handleListDailyEntries(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const items = await query(pk, 'DAILY#');

  const entries = items.map((item) => ({
    batchId: item.batchId,
    date: item.date,
    birdAge: item.birdAge,
    feedKg: item.feedKg,
    waterL: item.waterL,
    mortalityCount: item.mortalityCount,
    eggsCollected: item.eggsCollected ?? null,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    updatedAt: item.updatedAt,
  }));

  return success({ entries });
}

async function handleGetDailyEntry(
  farmId: string,
  batchId: string,
  date: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const sk = SK.daily(date);
  const item = await getItem(pk, sk);

  if (!item) {
    return notFound('ENTRY_NOT_FOUND', `No daily entry found for ${date}`);
  }

  return success({
    batchId: item.batchId,
    date: item.date,
    birdAge: item.birdAge,
    feedKg: item.feedKg,
    waterL: item.waterL,
    mortalityCount: item.mortalityCount,
    eggsCollected: item.eggsCollected ?? null,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    updatedAt: item.updatedAt,
  });
}
