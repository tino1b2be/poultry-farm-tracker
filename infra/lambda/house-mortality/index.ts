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
import { houseMortalitySchema } from '../shared/validation';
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
    try { claims = extractClaims(event); }
    catch { return unauthorized('Missing or invalid authentication'); }

    const profile = await getUserProfile(claims.userId);
    if (!profile) return forbidden('User is not associated with any farm');
    const { farmId, role, userId } = profile;

    const match = path.match(/^\/houses\/([^/]+)\/mortality$/);
    if (method === 'POST' && match) {
      if (role !== 'owner' && role !== 'operator') return forbidden('Viewers cannot record mortality details');
      return handleCreate(event, farmId, match[1], userId);
    }
    if (method === 'GET' && match) {
      return handleList(farmId, match[1]);
    }
    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('houseMortality error:', err);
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

  const parsed = houseMortalitySchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('VALIDATION_ERROR', parsed.error.errors.map((e) => e.message).join('; '));
  }

  const house = await getItem(farmPK(farmId), SK.house(houseId));
  if (!house) return notFound('HOUSE_NOT_FOUND', `House ${houseId} not found`);

  const { date, numberDead, suspectedCause, actionTaken, notes } = parsed.data;
  const recordId = randomUUID();
  const now = new Date().toISOString();

  await putItem({
    PK: housePK(farmId, houseId),
    SK: SK.mortality(date, recordId),
    GSI2PK: farmPK(farmId),
    GSI2SK: GSI2SK_H.mortality(date, recordId),
    GSI3PK: houseGSI3PK(houseId),
    GSI3SK: SK.mortality(date, recordId),
    recordId, houseId, farmId, date, numberDead, suspectedCause,
    actionTaken: actionTaken ?? null,
    notes: notes ?? null,
    createdAt: now, createdBy: userId,
  });

  return created({
    recordId, houseId, farmId, date, numberDead, suspectedCause,
    actionTaken: actionTaken ?? null, notes: notes ?? null,
    createdAt: now, createdBy: userId,
  });
}

async function handleList(farmId: string, houseId: string): Promise<APIGatewayProxyResultV2> {
  const items = await query(housePK(farmId, houseId), 'MORT#');
  return success({
    mortalities: items.map((i) => ({
      recordId: i.recordId, houseId: i.houseId, date: i.date,
      numberDead: i.numberDead, suspectedCause: i.suspectedCause,
      actionTaken: i.actionTaken ?? null, notes: i.notes ?? null,
      createdAt: i.createdAt,
    })),
  });
}
