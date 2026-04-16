import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'crypto';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, putItem, query, getItem } from '../shared/db';
import { birdSaleSchema } from '../shared/validation';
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

    const batchMatch = path.match(/^\/batches\/([^/]+)\/bird-sales$/);
    if (!batchMatch) {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    const batchId = batchMatch[1];

    if (method === 'POST') {
      return handleCreateBirdSale(event, farmId, batchId, userId);
    }

    if (method === 'GET') {
      return handleListBirdSales(farmId, batchId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('birdSales error:', err);
    return serverError('Internal server error');
  }
};

async function computeLiveBirdCount(farmId: string, batchId: string): Promise<number> {
  // Get batch metadata to find birdsStocked
  const batch = await getItem(farmPK(farmId), SK.batch(batchId));
  const birdsStocked = (batch?.birdsStocked as number) ?? 0;

  // Query daily entries to sum total mortality
  const pk = batchPK(farmId, batchId);
  const dailyEntries = await query(pk, 'DAILY#');
  const totalMortality = dailyEntries.reduce(
    (sum, entry) => sum + ((entry.mortalityCount as number) ?? 0),
    0,
  );

  return birdsStocked - totalMortality;
}

async function handleCreateBirdSale(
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

  const parsed = birdSaleSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { date, buyerName, quantitySold, pricePerBird, paymentMethod, notes } = parsed.data;

  const totalRevenue = calculateTotal(quantitySold, pricePerBird);
  const liveBirdCount = await computeLiveBirdCount(farmId, batchId);

  // Determine warning if overselling
  let warning: string | null = null;
  if (quantitySold > liveBirdCount) {
    warning = `Warning: quantity sold (${quantitySold}) exceeds current live bird count (${liveBirdCount})`;
  }

  const recordId = randomUUID();
  const now = new Date().toISOString();
  const pk = batchPK(farmId, batchId);
  const sk = SK.birdSale(date, recordId);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    GSI2PK: farmPK(farmId),
    GSI2SK: `BIRDSALE#${date}#${recordId}`,
    recordId,
    batchId,
    date,
    buyerName,
    quantitySold,
    pricePerBird,
    totalRevenue,
    paymentMethod,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  await putItem(record);

  const responseBody: Record<string, unknown> = {
    recordId,
    batchId,
    date,
    buyerName,
    quantitySold,
    pricePerBird,
    totalRevenue,
    liveBirdCount,
    paymentMethod,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  if (warning) {
    responseBody.warning = warning;
  }

  return created(responseBody);
}

async function handleListBirdSales(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const items = await query(pk, 'BIRDSALE#');

  const sales = items.map((item) => ({
    recordId: item.recordId,
    batchId: item.batchId,
    date: item.date,
    buyerName: item.buyerName,
    quantitySold: item.quantitySold,
    pricePerBird: item.pricePerBird,
    totalRevenue: item.totalRevenue,
    paymentMethod: item.paymentMethod,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  }));

  return success({ sales });
}
