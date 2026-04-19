import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import {
  farmPK,
  housePK,
  houseGSI3PK,
  SK,
  GSI2SK_H,
  putItem,
  getItem,
  query,
  deleteItem,
} from '../shared/db';
import { birdAdditionSchema } from '../shared/validation';
import {
  success,
  created,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  serverError,
} from '../shared/response';
import { randomUUID } from 'crypto';

const DELETE_WINDOW_MS = 24 * 60 * 60 * 1000;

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
    if (!profile) return forbidden('User is not associated with any farm');
    const { farmId, role, userId } = profile;

    const listMatch = path.match(/^\/houses\/([^/]+)\/bird-additions$/);
    const itemMatch = path.match(/^\/houses\/([^/]+)\/bird-additions\/([^/]+)$/);

    if (method === 'POST' && listMatch) {
      if (role !== 'owner' && role !== 'operator') return forbidden('Viewers cannot record bird additions');
      return handleCreate(event, farmId, listMatch[1], userId);
    }
    if (method === 'GET' && listMatch) {
      return handleList(farmId, listMatch[1]);
    }
    if (method === 'DELETE' && itemMatch) {
      if (role !== 'owner') return forbidden('Only the farm owner can delete bird additions');
      return handleDelete(farmId, itemMatch[1], itemMatch[2]);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('birdAddition error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreate(
  event: APIGatewayProxyEventV2,
  farmId: string,
  houseId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  let body: unknown;
  try { body = JSON.parse(event.body || '{}'); }
  catch { return badRequest('INVALID_JSON', 'Request body must be valid JSON'); }

  const parsed = birdAdditionSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('VALIDATION_ERROR', parsed.error.errors.map((e) => e.message).join('; '));
  }

  // Verify the house exists
  const house = await getItem(farmPK(farmId), SK.house(houseId));
  if (!house) return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);

  const { date, quantity, costPerBird, totalCost, supplier, ageAtPlacementWeeks, notes } = parsed.data;
  const recordId = randomUUID();
  const now = new Date().toISOString();

  const record: Record<string, unknown> = {
    PK: housePK(farmId, houseId),
    SK: SK.birdAddition(date, recordId),
    GSI2PK: farmPK(farmId),
    GSI2SK: GSI2SK_H.birdAddition(date, recordId),
    GSI3PK: houseGSI3PK(houseId),
    GSI3SK: SK.birdAddition(date, recordId),
    recordId,
    houseId,
    farmId,
    date,
    quantity,
    costPerBird,
    totalCost,
    supplier: supplier ?? null,
    ageAtPlacementWeeks,
    notes: notes ?? null,
    createdAt: now,
    createdBy: userId,
  };

  await putItem(record);

  return created({
    recordId,
    houseId,
    farmId,
    date,
    quantity,
    costPerBird,
    totalCost,
    supplier: supplier ?? null,
    ageAtPlacementWeeks,
    notes: notes ?? null,
    createdAt: now,
    createdBy: userId,
  });
}

async function handleList(
  farmId: string,
  houseId: string,
): Promise<APIGatewayProxyResultV2> {
  const items = await query(housePK(farmId, houseId), 'BIRDADD#');
  // Sort by date descending (SK contains date prefix)
  const sorted = items.sort((a, b) => (b.SK as string).localeCompare(a.SK as string));
  const additions = sorted.map((item) => ({
    recordId: item.recordId,
    houseId: item.houseId,
    farmId: item.farmId,
    date: item.date,
    quantity: item.quantity,
    costPerBird: item.costPerBird,
    totalCost: item.totalCost,
    supplier: item.supplier ?? null,
    ageAtPlacementWeeks: item.ageAtPlacementWeeks,
    notes: item.notes ?? null,
    createdAt: item.createdAt,
    createdBy: item.createdBy,
  }));
  return success({ additions });
}

async function handleDelete(
  farmId: string,
  houseId: string,
  recordId: string,
): Promise<APIGatewayProxyResultV2> {
  // Find the record via query (we don't have date in the path, so scan the house's additions)
  const items = await query(housePK(farmId, houseId), 'BIRDADD#');
  const record = items.find((r) => r.recordId === recordId);
  if (!record) {
    return notFound('ADDITION_NOT_FOUND', `Bird addition ${recordId} not found`);
  }

  const createdAt = new Date(record.createdAt as string).getTime();
  if (Date.now() - createdAt > DELETE_WINDOW_MS) {
    return badRequest('DELETE_WINDOW_EXPIRED', 'Bird additions can only be deleted within 24 hours of creation');
  }

  await deleteItem(record.PK as string, record.SK as string);
  return success({ recordId, deleted: true });
}
