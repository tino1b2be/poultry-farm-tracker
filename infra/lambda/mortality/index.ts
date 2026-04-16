import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'crypto';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, putItem, query } from '../shared/db';
import { mortalitySchema } from '../shared/validation';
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

    const batchMatch = path.match(/^\/batches\/([^/]+)\/mortality$/);
    if (!batchMatch) {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    const batchId = batchMatch[1];

    if (method === 'POST') {
      return handleCreateMortality(event, farmId, batchId, userId);
    }

    if (method === 'GET') {
      return handleListMortality(farmId, batchId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('mortality error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateMortality(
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

  const parsed = mortalitySchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { date, numberDead, suspectedCause, actionTaken, notes } = parsed.data;

  const recordId = randomUUID();
  const now = new Date().toISOString();
  const pk = batchPK(farmId, batchId);
  const sk = SK.mortality(date, recordId);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    GSI2PK: farmPK(farmId),
    GSI2SK: `MORT#${date}#${recordId}`,
    recordId,
    batchId,
    date,
    numberDead,
    suspectedCause,
    actionTaken: actionTaken ?? null,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  await putItem(record);

  return created({
    recordId,
    batchId,
    date,
    numberDead,
    suspectedCause,
    actionTaken: actionTaken ?? null,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  });
}

async function handleListMortality(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const items = await query(pk, 'MORT#');

  const mortalityRecords = items.map((item) => ({
    recordId: item.recordId,
    batchId: item.batchId,
    date: item.date,
    numberDead: item.numberDead,
    suspectedCause: item.suspectedCause,
    actionTaken: item.actionTaken ?? null,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  }));

  return success({ mortalityRecords });
}
