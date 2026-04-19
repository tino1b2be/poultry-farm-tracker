// ── Key-building helpers ──────────────────────────────────────────────
// Pure functions that construct DynamoDB PK/SK values according to the
// single-table design documented in the design doc.

/** Build a farm-scoped partition key: FARM#{farmId} */
export function farmPK(farmId: string): string {
  return `FARM#${farmId}`;
}

/** Build a batch-scoped partition key: FARM#{farmId}#BATCH#{batchId} */
export function batchPK(farmId: string, batchId: string): string {
  return `FARM#${farmId}#BATCH#${batchId}`;
}

/** Build a house-scoped partition key: FARM#{farmId}#HOUSE#{houseId} */
export function housePK(farmId: string, houseId: string): string {
  return `FARM#${farmId}#HOUSE#${houseId}`;
}

/** Build a house GSI-3 partition key: HOUSE#{houseId} */
export function houseGSI3PK(houseId: string): string {
  return `HOUSE#${houseId}`;
}

// ── Sort-key builders ────────────────────────────────────────────────

export const SK = {
  meta: (): string => 'META',
  batch: (batchId: string): string => `BATCH#${batchId}`,
  house: (houseId: string): string => `HOUSE#${houseId}`,
  daily: (date: string): string => `DAILY#${date}`,
  feed: (date: string, recordId: string): string => `FEED#${date}#${recordId}`,
  birdSale: (date: string, recordId: string): string => `BIRDSALE#${date}#${recordId}`,
  eggSale: (date: string, recordId: string): string => `EGGSALE#${date}#${recordId}`,
  expense: (date: string, recordId: string): string => `EXPENSE#${date}#${recordId}`,
  vaccination: (date: string, recordId: string): string => `VAC#${date}#${recordId}`,
  mortality: (date: string, recordId: string): string => `MORT#${date}#${recordId}`,
  inventory: (itemName: string, date: string, recordId: string): string =>
    `INV#${itemName}#${date}#${recordId}`,
  homeUse: (date: string, recordId: string): string => `HOMEUSE#${date}#${recordId}`,
  birdAddition: (date: string, recordId: string): string => `BIRDADD#${date}#${recordId}`,
  user: (userId: string): string => `USER#${userId}`,
  invite: (code: string): string => `INVITE#${code}`,
} as const;

// ── GSI-2 sort key builders for house records (H-prefixed to distinguish from batch records) ──

export const GSI2SK_H = {
  daily: (date: string): string => `HDAILY#${date}`,
  feed: (date: string, recordId: string): string => `HFEED#${date}#${recordId}`,
  birdSale: (date: string, recordId: string): string => `HBIRDSALE#${date}#${recordId}`,
  eggSale: (date: string, recordId: string): string => `HEGGSALE#${date}#${recordId}`,
  expense: (date: string, recordId: string): string => `HEXPENSE#${date}#${recordId}`,
  vaccination: (date: string, recordId: string): string => `HVAC#${date}#${recordId}`,
  mortality: (date: string, recordId: string): string => `HMORT#${date}#${recordId}`,
  homeUse: (date: string, recordId: string): string => `HHOMEUSE#${date}#${recordId}`,
  birdAddition: (date: string, recordId: string): string => `BIRDADD#${date}#${recordId}`,
} as const;

// ── DynamoDB client setup ────────────────────────────────────────────

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  DeleteCommand,
} from '@aws-sdk/lib-dynamodb';

const client = new DynamoDBClient({});
export const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

const TABLE_NAME = process.env.TABLE_NAME || '';

export async function getItem(pk: string, sk: string): Promise<Record<string, unknown> | null> {
  const result = await docClient.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: sk },
    }),
  );
  return (result.Item as Record<string, unknown>) ?? null;
}

export async function putItem(item: Record<string, unknown>): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: item,
    }),
  );
}

export async function query(
  pk: string,
  skPrefix?: string,
  indexName?: string,
  pkField = 'PK',
  skField = 'SK',
): Promise<Record<string, unknown>[]> {
  const keyCondition = skPrefix
    ? `${pkField} = :pk AND begins_with(${skField}, :skPrefix)`
    : `${pkField} = :pk`;

  const expressionValues: Record<string, unknown> = { ':pk': pk };
  if (skPrefix) {
    expressionValues[':skPrefix'] = skPrefix;
  }

  const items: Record<string, unknown>[] = [];
  let lastKey: Record<string, unknown> | undefined;

  do {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: indexName,
        KeyConditionExpression: keyCondition,
        ExpressionAttributeValues: expressionValues,
        ExclusiveStartKey: lastKey,
      }),
    );
    if (result.Items) {
      items.push(...(result.Items as Record<string, unknown>[]));
    }
    lastKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  return items;
}

export async function updateItem(
  pk: string,
  sk: string,
  updates: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const keys = Object.keys(updates);
  if (keys.length === 0) return null;

  const expressionParts: string[] = [];
  const expressionNames: Record<string, string> = {};
  const expressionValues: Record<string, unknown> = {};

  keys.forEach((key, i) => {
    const nameAlias = `#f${i}`;
    const valueAlias = `:v${i}`;
    expressionParts.push(`${nameAlias} = ${valueAlias}`);
    expressionNames[nameAlias] = key;
    expressionValues[valueAlias] = updates[key];
  });

  const result = await docClient.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: sk },
      UpdateExpression: `SET ${expressionParts.join(', ')}`,
      ExpressionAttributeNames: expressionNames,
      ExpressionAttributeValues: expressionValues,
      ReturnValues: 'ALL_NEW',
    }),
  );
  return (result.Attributes as Record<string, unknown>) ?? null;
}

export async function deleteItem(pk: string, sk: string): Promise<void> {
  await docClient.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: sk },
    }),
  );
}
