import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims } from '../shared/auth';
import { farmPK, SK, putItem, getItem, query } from '../shared/db';
import { createFarmSchema } from '../shared/validation';
import { success, created, badRequest, unauthorized, serverError } from '../shared/response';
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

    // POST /farms — create a new farm
    if (method === 'POST' && path === '/farms') {
      return handleCreateFarm(event, claims.userId, claims.email);
    }

    // GET /farms/me — get current user's farm(s)
    if (method === 'GET' && path === '/farms/me') {
      return handleGetMyFarms(claims.userId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('farmOnboard error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateFarm(
  event: APIGatewayProxyEventV2,
  userId: string,
  email: string,
): Promise<APIGatewayProxyResultV2> {
  // Parse and validate body
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = createFarmSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { name, location, contact } = parsed.data;
  const farmId = randomUUID();
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  // Create Farm record
  await putItem({
    PK: farmPK(farmId),
    SK: SK.meta(),
    farmId,
    name,
    location,
    contact,
    ownerId: userId,
    createdAt: now,
  });

  // Create User Profile record with role=owner
  await putItem({
    PK: farmPK(farmId),
    SK: SK.user(userId),
    GSI1PK: `USER#${userId}`,
    GSI1SK: farmPK(farmId),
    userId,
    email,
    name: email, // default display name to email; can be updated later
    role: 'owner',
    farmId,
    joinDate: now,
  });

  // Create default House record for layer operations
  const defaultHouseId = randomUUID();
  await putItem({
    PK: farmPK(farmId),
    SK: SK.house(defaultHouseId),
    houseId: defaultHouseId,
    farmId,
    name: 'Main House',
    description: null,
    startDate: today,
    isDefault: true,
    status: 'active',
    isMolting: false,
    moltStartDate: null,
    moltEndDate: null,
    lightingHoursTarget: null,
    notes: null,
    createdAt: now,
    createdBy: userId,
  });

  return created({ farmId, name, createdAt: now, defaultHouseId });
}

async function handleGetMyFarms(userId: string): Promise<APIGatewayProxyResultV2> {
  // Look up user's farm associations via GSI-1
  const userProfiles = await query(`USER#${userId}`, undefined, 'GSI1', 'GSI1PK', 'GSI1SK');

  if (!userProfiles.length) {
    return success({ farms: [] });
  }

  // For each farm association, fetch the farm metadata
  const farms = await Promise.all(
    userProfiles.map(async (profile) => {
      const farmId = profile.farmId as string;
      const farmMeta = await getItem(farmPK(farmId), SK.meta());
      return {
        farmId,
        name: farmMeta?.name ?? null,
        location: farmMeta?.location ?? null,
        contact: farmMeta?.contact ?? null,
        ownerId: farmMeta?.ownerId ?? null,
        createdAt: farmMeta?.createdAt ?? null,
        role: profile.role,
      };
    }),
  );

  return success({ farms });
}
