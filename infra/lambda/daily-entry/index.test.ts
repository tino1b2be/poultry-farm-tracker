import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
    daily: (date: string) => `DAILY#${date}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem, query } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

function makeEvent(overrides: {
  method?: string;
  path?: string;
  body?: string | null;
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', body = null } = overrides;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: { jwt: { claims: { sub: 'user-123', email: 'test@example.com' } } },
    },
    rawPath: path,
    body,
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

const broilerBatch = {
  batchId: 'batch-1',
  farmId: 'farm-abc',
  flockType: 'broiler',
  name: 'Broiler Batch 1',
  birdsStocked: 500,
  startDate: '2024-01-01',
  status: 'active',
};

const layerBatch = {
  ...broilerBatch,
  flockType: 'layer',
  name: 'Layer Batch 1',
};

const validDailyBody = {
  date: '2024-01-10',
  feedKg: 25.5,
  waterL: 40,
  mortalityCount: 2,
  notes: 'All good',
};

describe('dailyEntry handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-123',
      email: 'test@example.com',
      name: 'Test User',
      role: 'operator',
      farmId: 'farm-abc',
    });
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/daily' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/daily' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/daily', () => {
    it('creates a daily entry for a broiler batch and returns 200', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify(validDailyBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-01-10');
      expect(body.birdAge).toBe(10); // day 1 = Jan 1, day 10 = Jan 10
      expect(body.feedKg).toBe(25.5);
      expect(body.waterL).toBe(40);
      expect(body.mortalityCount).toBe(2);
      expect(body.eggsCollected).toBeNull(); // broiler batch
      expect(body.notes).toBe('All good');
      expect(body.createdBy).toBe('user-123');
      expect(body.updatedAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('DAILY#2024-01-10');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('DAILY#2024-01-10');
    });

    it('creates a daily entry for a layer batch with eggsCollected', async () => {
      vi.mocked(getItem).mockResolvedValue(layerBatch);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ ...validDailyBody, eggsCollected: 150 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.eggsCollected).toBe(150);
    });

    it('defaults eggsCollected to 0 for layer batch when not provided', async () => {
      vi.mocked(getItem).mockResolvedValue(layerBatch);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify(validDailyBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.eggsCollected).toBe(0);
    });

    it('rejects eggsCollected for broiler batches', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ ...validDailyBody, eggsCollected: 50 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
      expect(body.message).toContain('layer');
    });

    it('returns 404 when batch does not exist', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/nonexistent/daily',
        body: JSON.stringify(validDailyBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('BATCH_NOT_FOUND');
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for negative feedKg', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ ...validDailyBody, feedKg: -5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative waterL', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ ...validDailyBody, waterL: -1 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for negative mortalityCount', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ ...validDailyBody, mortalityCount: -3 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ date: '2024-01-10' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/daily',
        body: JSON.stringify({ ...validDailyBody, date: '10-01-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });

  describe('GET /batches/{batchId}/daily', () => {
    it('returns all daily entries for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { batchId: 'batch-1', date: '2024-01-01', birdAge: 1, feedKg: 10, waterL: 20, mortalityCount: 0, eggsCollected: null, notes: null, createdBy: 'user-123', updatedAt: '2024-01-01T12:00:00Z' },
        { batchId: 'batch-1', date: '2024-01-02', birdAge: 2, feedKg: 12, waterL: 22, mortalityCount: 1, eggsCollected: null, notes: 'One dead', createdBy: 'user-123', updatedAt: '2024-01-02T12:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/daily' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.entries).toHaveLength(2);
      expect(body.entries[0].date).toBe('2024-01-01');
      expect(body.entries[1].date).toBe('2024-01-02');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'DAILY#');
    });

    it('returns empty array when no entries exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/daily' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.entries).toEqual([]);
    });
  });

  describe('GET /batches/{batchId}/daily/{date}', () => {
    it('returns a single daily entry by date', async () => {
      vi.mocked(getItem).mockResolvedValue({
        batchId: 'batch-1', date: '2024-01-05', birdAge: 5, feedKg: 15, waterL: 30, mortalityCount: 0, eggsCollected: null, notes: null, createdBy: 'user-123', updatedAt: '2024-01-05T12:00:00Z',
      });

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/daily/2024-01-05' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.date).toBe('2024-01-05');
      expect(body.birdAge).toBe(5);
      expect(body.feedKg).toBe(15);

      expect(getItem).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'DAILY#2024-01-05');
    });

    it('returns 404 when entry does not exist for date', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/daily/2024-01-20' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('ENTRY_NOT_FOUND');
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown routes', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/daily' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });
});
