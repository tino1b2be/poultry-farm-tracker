import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'crypto';
import { extractClaims, getUserProfile } from '../shared/auth';
import { batchPK, farmPK, SK, putItem, getItem, query } from '../shared/db';
import { vaccinationSchema } from '../shared/validation';
import { calculateBirdAge } from '../shared/calculations';
import { created, success, badRequest, unauthorized, forbidden, notFound, serverError } from '../shared/response';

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

    const batchMatch = path.match(/^\/batches\/([^/]+)\/vaccinations$/);
    if (!batchMatch) {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    const batchId = batchMatch[1];

    if (method === 'POST') {
      return handleCreateVaccination(event, farmId, batchId, userId);
    }

    if (method === 'GET') {
      return handleListVaccinations(farmId, batchId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('vaccination error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateVaccination(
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

  const parsed = vaccinationSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { date, vaccineName, method, dosage, notes } = parsed.data;

  // Look up the batch to get startDate for birdAge calculation
  const batch = await getItem(farmPK(farmId), SK.batch(batchId));
  if (!batch) {
    return notFound('BATCH_NOT_FOUND', `Batch ${batchId} not found`);
  }

  const birdAge = calculateBirdAge(batch.startDate as string, date);

  const recordId = randomUUID();
  const now = new Date().toISOString();
  const pk = batchPK(farmId, batchId);
  const sk = SK.vaccination(date, recordId);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    GSI2PK: farmPK(farmId),
    GSI2SK: `VAC#${date}#${recordId}`,
    recordId,
    batchId,
    date,
    vaccineName,
    method,
    dosage,
    birdAge,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  await putItem(record);

  return created({
    recordId,
    batchId,
    date,
    vaccineName,
    method,
    dosage,
    birdAge,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  });
}

async function handleListVaccinations(
  farmId: string,
  batchId: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = batchPK(farmId, batchId);
  const items = await query(pk, 'VAC#');

  const vaccinations = items.map((item) => ({
    recordId: item.recordId,
    batchId: item.batchId,
    date: item.date,
    vaccineName: item.vaccineName,
    method: item.method,
    dosage: item.dosage,
    birdAge: item.birdAge,
    notes: item.notes ?? null,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  }));

  // Sort by date descending
  vaccinations.sort((a, b) => {
    if (a.date > b.date) return -1;
    if (a.date < b.date) return 1;
    return 0;
  });

  return success({ vaccinations });
}
