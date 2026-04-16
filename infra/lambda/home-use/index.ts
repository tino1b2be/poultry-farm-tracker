import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'crypto';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, putItem, query, getItem } from '../shared/db';
import { homeUseSchema } from '../shared/validation';
import { created, success, badRequest, unauthorized, forbidden, serverError } from '../shared/response';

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

    const batchMatch = path.match(/^\/batches\/([^/]+)\/home-use$/);
    if (!batchMatch) {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    const batchId = batchMatch[1];

    if (method === 'POST') {
      return handleCreateHomeUse(event, farmId, batchId, userId);
    }

    if (method === 'GET') {
      return handleListHomeUse(farmId, batchId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('homeUse error:', err);
    return serverError('Internal server error');
  }
};

/**
 * Compute the average selling price for birds by querying all BIRDSALE# records.
 * Returns null if no bird sales exist.
 */
async function getAverageBirdPrice(farmId: string, batchId: string): Promise<number | null> {
  const pk = batchPK(farmId, batchId);
  const sales = await query(pk, 'BIRDSALE#');
  if (sales.length === 0) return null;

  const totalRevenue = sales.reduce((sum, s) => sum + ((s.totalRevenue as number) ?? 0), 0);
  const totalQuantity = sales.reduce((sum, s) => sum + ((s.quantitySold as number) ?? 0), 0);
  if (totalQuantity === 0) return null;

  return totalRevenue / totalQuantity;
}

/**
 * Compute the average selling price for eggs by querying all EGGSALE# records.
 * Returns null if no egg sales exist.
 */
async function getAverageEggPrice(farmId: string, batchId: string): Promise<number | null> {
  const pk = batchPK(farmId, batchId);
  const sales = await query(pk, 'EGGSALE#');
  if (sales.length === 0) return null;

  const totalRevenue = sales.reduce((sum, s) => sum + ((s.totalRevenue as number) ?? 0), 0);
  const totalCrates = sales.reduce((sum, s) => sum + ((s.cratesSold as number) ?? 0), 0);
  if (totalCrates === 0) return null;

  return totalRevenue / totalCrates;
}

async function handleCreateHomeUse(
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

  const parsed = homeUseSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { date, type, quantity, reason, estimatedPrice, notes } = parsed.data;

  // Calculate marketValue from average selling price
  let avgPrice: number | null = null;
  if (type === 'bird') {
    avgPrice = await getAverageBirdPrice(farmId, batchId);
  } else {
    avgPrice = await getAverageEggPrice(farmId, batchId);
  }

  // If no prior sales exist, require estimatedPrice
  if (avgPrice === null) {
    if (estimatedPrice == null || estimatedPrice <= 0) {
      return badRequest(
        'ESTIMATED_PRICE_REQUIRED',
        'No prior sales exist for this type. Please provide a positive estimatedPrice.',
      );
    }
    avgPrice = estimatedPrice;
  }

  const marketValue = quantity * avgPrice;

  const recordId = randomUUID();
  const now = new Date().toISOString();
  const pk = batchPK(farmId, batchId);
  const sk = SK.homeUse(date, recordId);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    GSI2PK: farmPK(farmId),
    GSI2SK: `HOMEUSE#${date}#${recordId}`,
    recordId,
    batchId,
    date,
    type,
    quantity,
    reason,
    marketValue,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  await putItem(record);

  return created({
    recordId,
    batchId,
    date,
    type,
    quantity,
    reason,
    marketValue,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  });
}

async function handleListHomeUse(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const items = await query(pk, 'HOMEUSE#');

  const records = items.map((item) => ({
    recordId: item.recordId,
    batchId: item.batchId,
    date: item.date,
    type: item.type,
    quantity: item.quantity,
    reason: item.reason,
    marketValue: item.marketValue,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  }));

  return success({ records });
}
