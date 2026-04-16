import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'crypto';
import { extractClaims, getUserProfile } from '../shared/auth';
import { farmPK, SK, putItem, query } from '../shared/db';
import { inventorySchema } from '../shared/validation';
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

    // Match /farms/inventory
    if (!path.match(/^\/farms\/inventory$/)) {
      return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
    }

    if (method === 'POST') {
      return handleCreateInventory(event, farmId, userId);
    }

    if (method === 'GET') {
      return handleListInventory(farmId);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('inventory error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateInventory(
  event: APIGatewayProxyEventV2,
  farmId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  // Parse and validate body
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = inventorySchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { date, itemName, quantityIn, quantityUsed, unit, notes } = parsed.data;

  // Calculate running balance: query all previous entries for same item
  const pk = farmPK(farmId);
  const existingEntries = await query(pk, `INV#${itemName}#`);

  const previousBalance = existingEntries.reduce((sum, entry) => {
    return sum + ((entry.quantityIn as number) || 0) - ((entry.quantityUsed as number) || 0);
  }, 0);

  const runningBalance = previousBalance + quantityIn - quantityUsed;

  const recordId = randomUUID();
  const now = new Date().toISOString();
  const sk = SK.inventory(itemName, date, recordId);

  const record: Record<string, unknown> = {
    PK: pk,
    SK: sk,
    recordId,
    date,
    itemName,
    quantityIn,
    quantityUsed,
    unit,
    runningBalance,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
  };

  await putItem(record);

  // Check for negative balance warning
  const warning = runningBalance < 0
    ? `Warning: Running balance for "${itemName}" is negative (${runningBalance})`
    : undefined;

  return created({
    recordId,
    date,
    itemName,
    quantityIn,
    quantityUsed,
    unit,
    runningBalance,
    notes: notes ?? null,
    createdBy: userId,
    createdAt: now,
    ...(warning ? { warning } : {}),
  });
}

async function handleListInventory(farmId: string): Promise<APIGatewayProxyResultV2> {
  const pk = farmPK(farmId);
  const items = await query(pk, 'INV#');

  // Group entries by itemName and compute current balance per item
  const itemMap = new Map<string, { entries: Record<string, unknown>[]; currentBalance: number; unit: string }>();

  for (const item of items) {
    const name = item.itemName as string;
    if (!itemMap.has(name)) {
      itemMap.set(name, { entries: [], currentBalance: 0, unit: item.unit as string });
    }
    const group = itemMap.get(name)!;
    group.entries.push(item);
    group.currentBalance += ((item.quantityIn as number) || 0) - ((item.quantityUsed as number) || 0);
  }

  const inventory = Array.from(itemMap.entries()).map(([itemName, data]) => ({
    itemName,
    currentBalance: data.currentBalance,
    unit: data.unit,
    entries: data.entries.map((entry) => ({
      recordId: entry.recordId,
      date: entry.date,
      quantityIn: entry.quantityIn,
      quantityUsed: entry.quantityUsed,
      unit: entry.unit,
      runningBalance: entry.runningBalance,
      notes: entry.notes ?? null,
      createdBy: entry.createdBy,
      createdAt: entry.createdAt,
    })),
  }));

  return success({ inventory });
}
