import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'crypto';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, putItem, query, getItem } from '../shared/db';
import { eggSaleSchema } from '../shared/validation';
import { created, success, badRequest, unauthorized, forbidden, serverError } from '../shared/response';
import { calculateTotal } from '../shared/calculations';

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

    const batchMatch = path.match(/^\/batches\/([^/]+)\/egg-sales$/);
    if (!batchMatch) {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    const batchId = batchMatch[1];

    if (method === 'POST') {
      return handleCreateEggSale(event, farmId, batchId, userId);
    }

    if (method === 'GET') {
      return handleListEggSales(farmId, batchId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('eggSales error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateEggSale(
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

  const parsed = eggSaleSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  // Verify batch flockType is "layer" — reject for broiler
  const batch = await getItem(farmPK(farmId), SK.batch(batchId));
  if (!batch) {
    return badRequest('BATCH_NOT_FOUND', 'Batch not found');
  }

  if (batch.flockType !== 'layer') {
    return badRequest('INVALID_FLOCK_TYPE', 'Egg sales are only allowed for layer batches');
  }

  const { date, buyerName, cratesSold, pricePerCrate, paymentMethod, notes } = parsed.data;

  const totalRevenue = calculateTotal(cratesSold, pricePerCrate);

  const recordId = randomUUID();
  const now = new Date().toISOString();
  const pk = batchPK(farmId, batchId);
  const sk = SK.eggSale(date, recordId);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    GSI2PK: farmPK(farmId),
    GSI2SK: `EGGSALE#${date}#${recordId}`,
    recordId,
    batchId,
    date,
    buyerName,
    cratesSold,
    pricePerCrate,
    totalRevenue,
    paymentMethod,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  await putItem(record);

  return created({
    recordId,
    batchId,
    date,
    buyerName,
    cratesSold,
    pricePerCrate,
    totalRevenue,
    paymentMethod,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  });
}

async function handleListEggSales(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const items = await query(pk, 'EGGSALE#');

  const sales = items.map((item) => ({
    recordId: item.recordId,
    batchId: item.batchId,
    date: item.date,
    buyerName: item.buyerName,
    cratesSold: item.cratesSold,
    pricePerCrate: item.pricePerCrate,
    totalRevenue: item.totalRevenue,
    paymentMethod: item.paymentMethod,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  }));

  return success({ sales });
}
