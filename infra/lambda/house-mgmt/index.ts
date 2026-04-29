import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { farmPK, SK, putItem, getItem, query, updateItem } from '../shared/db';
import { createHouseSchema, updateHouseSchema } from '../shared/validation';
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

    const { farmId, role, userId } = profile;

    // POST /houses — create a new house (owner only)
    if (method === 'POST' && path === '/houses') {
      if (role !== 'owner') return forbidden('Only the farm owner can create houses');
      return handleCreateHouse(event, farmId, userId);
    }

    // GET /houses — list houses for the farm
    if (method === 'GET' && path === '/houses') {
      return handleListHouses(farmId);
    }

    const singleMatch = path.match(/^\/houses\/([^/]+)$/);

    // GET /houses/{houseId} — get details
    if (method === 'GET' && singleMatch) {
      return handleGetHouse(farmId, singleMatch[1]);
    }

    // PUT /houses/{houseId} — update (owner only)
    if (method === 'PUT' && singleMatch) {
      if (role !== 'owner') return forbidden('Only the farm owner can update houses');
      return handleUpdateHouse(event, farmId, singleMatch[1]);
    }

    // DELETE /houses/{houseId} — archive (owner only)
    if (method === 'DELETE' && singleMatch) {
      if (role !== 'owner') return forbidden('Only the farm owner can archive houses');
      return handleArchiveHouse(farmId, singleMatch[1]);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('houseMgmt error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateHouse(
  event: APIGatewayProxyEventV2,
  farmId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = createHouseSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const houseId = randomUUID();
  const now = new Date().toISOString();
  const { name, description, startDate, notes } = parsed.data;

  const record: Record<string, unknown> = {
    PK: farmPK(farmId),
    SK: SK.house(houseId),
    houseId,
    farmId,
    name,
    description: description ?? null,
    startDate,
    isDefault: false,
    status: 'active',
    // Phase 3 fields — pre-baked, not UI-exposed
    isMolting: false,
    moltStartDate: null,
    moltEndDate: null,
    lightingHoursTarget: null,
    notes: notes ?? null,
    createdAt: now,
    createdBy: userId,
  };

  await putItem(record);

  return created({
    houseId,
    farmId,
    name,
    description: description ?? null,
    startDate,
    isDefault: false,
    status: 'active',
    notes: notes ?? null,
    createdAt: now,
    createdBy: userId,
  });
}

async function handleListHouses(farmId: string): Promise<APIGatewayProxyResultV2> {
  const items = await query(farmPK(farmId), 'HOUSE#');

  const active: Record<string, unknown>[] = [];
  const archived: Record<string, unknown>[] = [];

  for (const item of items) {
    const house = {
      houseId: item.houseId,
      farmId: item.farmId,
      name: item.name,
      description: item.description ?? null,
      startDate: item.startDate,
      isDefault: item.isDefault ?? false,
      status: item.status,
      isMolting: item.isMolting ?? false,
      moltStartDate: item.moltStartDate ?? null,
      moltEndDate: item.moltEndDate ?? null,
      lightingHoursTarget: item.lightingHoursTarget ?? null,
      notes: item.notes ?? null,
      createdAt: item.createdAt,
    };

    if (item.status === 'archived') archived.push(house);
    else active.push(house);
  }

  return success({ active, archived });
}

async function handleGetHouse(
  farmId: string,
  houseId: string,
): Promise<APIGatewayProxyResultV2> {
  const item = await getItem(farmPK(farmId), SK.house(houseId));
  if (!item) {
    return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);
  }

  return success({
    houseId: item.houseId,
    farmId: item.farmId,
    name: item.name,
    description: item.description ?? null,
    startDate: item.startDate,
    isDefault: item.isDefault ?? false,
    status: item.status,
    isMolting: item.isMolting ?? false,
    moltStartDate: item.moltStartDate ?? null,
    moltEndDate: item.moltEndDate ?? null,
    lightingHoursTarget: item.lightingHoursTarget ?? null,
    notes: item.notes ?? null,
    createdAt: item.createdAt,
  });
}

async function handleUpdateHouse(
  event: APIGatewayProxyEventV2,
  farmId: string,
  houseId: string,
): Promise<APIGatewayProxyResultV2> {
  const existing = await getItem(farmPK(farmId), SK.house(houseId));
  if (!existing) {
    return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);
  }

  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = updateHouseSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(parsed.data)) {
    if (v !== undefined) updates[k] = v;
  }

  if (Object.keys(updates).length === 0) {
    return badRequest('VALIDATION_ERROR', 'No fields to update');
  }

  const updated = await updateItem(farmPK(farmId), SK.house(houseId), updates);
  return success({
    houseId,
    farmId,
    name: updated?.name,
    description: updated?.description ?? null,
    startDate: updated?.startDate,
    isDefault: updated?.isDefault ?? false,
    status: updated?.status,
    isMolting: updated?.isMolting ?? false,
    moltStartDate: updated?.moltStartDate ?? null,
    moltEndDate: updated?.moltEndDate ?? null,
    lightingHoursTarget: updated?.lightingHoursTarget ?? null,
    notes: updated?.notes ?? null,
  });
}

async function handleArchiveHouse(
  farmId: string,
  houseId: string,
): Promise<APIGatewayProxyResultV2> {
  const existing = await getItem(farmPK(farmId), SK.house(houseId));
  if (!existing) {
    return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);
  }

  if (existing.status === 'archived') {
    return badRequest('ALREADY_ARCHIVED', 'House is already archived');
  }

  // Default house cannot be archived while other houses exist
  if (existing.isDefault) {
    const allHouses = await query(farmPK(farmId), 'HOUSE#');
    const otherActive = allHouses.filter(
      (h) => h.houseId !== houseId && h.status === 'active',
    );
    if (otherActive.length > 0) {
      return badRequest(
        'DEFAULT_HOUSE_PROTECTED',
        'The default house cannot be archived while other active houses exist. Assign another house as default first.',
      );
    }
  }

  await updateItem(farmPK(farmId), SK.house(houseId), { status: 'archived' });
  return success({ houseId, farmId, status: 'archived' });
}
