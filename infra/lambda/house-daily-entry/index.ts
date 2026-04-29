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
} from '../shared/db';
import { houseDailyEntrySchema } from '../shared/validation';
import {
  success,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  serverError,
} from '../shared/response';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    const method = event.requestContext.http.method;
    const path = event.rawPath;

    let claims;
    try { claims = extractClaims(event); }
    catch { return unauthorized('Missing or invalid authentication'); }

    const profile = await getUserProfile(claims.userId);
    if (!profile) return forbidden('User is not associated with any farm');
    const { farmId, role, userId } = profile;

    const singleMatch = path.match(/^\/houses\/([^/]+)\/daily\/(\d{4}-\d{2}-\d{2})$/);
    if (method === 'GET' && singleMatch) {
      return handleGetOne(farmId, singleMatch[1], singleMatch[2]);
    }

    const listMatch = path.match(/^\/houses\/([^/]+)\/daily$/);
    if (method === 'POST' && listMatch) {
      if (role !== 'owner' && role !== 'operator') return forbidden('Viewers cannot log daily entries');
      return handleCreate(event, farmId, listMatch[1], userId);
    }
    if (method === 'GET' && listMatch) {
      return handleList(farmId, listMatch[1]);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('houseDailyEntry error:', err);
    return serverError('Internal server error');
  }
};

async function computeLiveBirdCount(
  farmId: string,
  houseId: string,
  asOfDate: string,
): Promise<number> {
  const pk = housePK(farmId, houseId);
  const [additions, dailies, birdSales, homeUse] = await Promise.all([
    query(pk, 'BIRDADD#'),
    query(pk, 'DAILY#'),
    query(pk, 'BIRDSALE#'),
    query(pk, 'HOMEUSE#'),
  ]);

  const addedUpToDate = additions
    .filter((a) => (a.date as string) <= asOfDate)
    .reduce((s, a) => s + ((a.quantity as number) ?? 0), 0);
  const mortalityUpToDate = dailies
    .filter((d) => (d.date as string) <= asOfDate)
    .reduce((s, d) => s + ((d.mortalityCount as number) ?? 0), 0);
  const soldUpToDate = birdSales
    .filter((s) => (s.date as string) <= asOfDate)
    .reduce((s, r) => s + ((r.quantitySold as number) ?? 0), 0);
  const homeUsedUpToDate = homeUse
    .filter((r) => (r.date as string) <= asOfDate && r.type === 'bird')
    .reduce((s, r) => s + ((r.quantity as number) ?? 0), 0);

  return addedUpToDate - mortalityUpToDate - soldUpToDate - homeUsedUpToDate;
}

async function handleCreate(
  event: APIGatewayProxyEventV2,
  farmId: string,
  houseId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  let body: unknown;
  try { body = JSON.parse(event.body || '{}'); }
  catch { return badRequest('INVALID_JSON', 'Request body must be valid JSON'); }

  const parsed = houseDailyEntrySchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('VALIDATION_ERROR', parsed.error.errors.map((e) => e.message).join('; '));
  }

  // Verify the house exists
  const house = await getItem(farmPK(farmId), SK.house(houseId));
  if (!house) return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);

  const {
    date, eggsCollected, eggsBroken, feedKg, waterL,
    mortalityCount, lightingHours, notes,
  } = parsed.data;

  const now = new Date().toISOString();
  const record: Record<string, unknown> = {
    PK: housePK(farmId, houseId),
    SK: SK.daily(date),
    GSI2PK: farmPK(farmId),
    GSI2SK: GSI2SK_H.daily(date),
    GSI3PK: houseGSI3PK(houseId),
    GSI3SK: SK.daily(date),
    houseId,
    farmId,
    date,
    eggsCollected,
    eggsBroken: eggsBroken ?? 0,
    feedKg: feedKg ?? null,
    waterL: waterL ?? null,
    mortalityCount: mortalityCount ?? 0,
    lightingHours: lightingHours ?? null,
    notes: notes ?? null,
    createdBy: userId,
    updatedAt: now,
  };

  await putItem(record);

  const liveBirdCountAtDate = await computeLiveBirdCount(farmId, houseId, date);
  const eggProductionRate = liveBirdCountAtDate > 0
    ? (eggsCollected / liveBirdCountAtDate) * 100
    : null;

  return success({
    houseId,
    farmId,
    date,
    eggsCollected,
    eggsBroken: eggsBroken ?? 0,
    feedKg: feedKg ?? null,
    waterL: waterL ?? null,
    mortalityCount: mortalityCount ?? 0,
    lightingHours: lightingHours ?? null,
    notes: notes ?? null,
    liveBirdCountAtDate,
    eggProductionRate,
    updatedAt: now,
    createdBy: userId,
  });
}

async function handleList(
  farmId: string,
  houseId: string,
): Promise<APIGatewayProxyResultV2> {
  const items = await query(housePK(farmId, houseId), 'DAILY#');
  // Sort ascending by date
  const sorted = items.sort((a, b) => (a.date as string).localeCompare(b.date as string));
  const entries = sorted.map((item) => ({
    houseId: item.houseId,
    farmId: item.farmId,
    date: item.date,
    eggsCollected: item.eggsCollected ?? 0,
    eggsBroken: item.eggsBroken ?? 0,
    feedKg: item.feedKg ?? null,
    waterL: item.waterL ?? null,
    mortalityCount: item.mortalityCount ?? 0,
    lightingHours: item.lightingHours ?? null,
    notes: item.notes ?? null,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
  }));
  return success({ entries });
}

async function handleGetOne(
  farmId: string,
  houseId: string,
  date: string,
): Promise<APIGatewayProxyResultV2> {
  const item = await getItem(housePK(farmId, houseId), SK.daily(date));
  if (!item) return notFound('ENTRY_NOT_FOUND', `No daily entry for ${date}`);

  const liveBirdCountAtDate = await computeLiveBirdCount(farmId, houseId, date);
  const eggs = (item.eggsCollected as number) ?? 0;
  const eggProductionRate = liveBirdCountAtDate > 0
    ? (eggs / liveBirdCountAtDate) * 100
    : null;

  return success({
    houseId: item.houseId,
    farmId: item.farmId,
    date: item.date,
    eggsCollected: eggs,
    eggsBroken: item.eggsBroken ?? 0,
    feedKg: item.feedKg ?? null,
    waterL: item.waterL ?? null,
    mortalityCount: item.mortalityCount ?? 0,
    lightingHours: item.lightingHours ?? null,
    notes: item.notes ?? null,
    liveBirdCountAtDate,
    eggProductionRate,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
  });
}
