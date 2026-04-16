import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    feed: (date: string, recordId: string) => `FEED#${date}#${recordId}`,
  },
  putItem: vi.fn(),
  query: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

// Mock crypto.randomUUID
vi.mock('crypto', () => ({
  randomUUID: () => 'test-uuid-1234',
}));

import { handler } from './index';
import { putItem, query } from '../shared/db';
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

const validFeedBody = {
  date: '2024-02-15',
  feedType: 'Starter Mash',
  quantityKg: 50,
  unitPrice: 0.75,
  supplier: 'AgriSupply Co',
  notes: 'Bulk purchase',
};

describe('feedPurchase handler', () => {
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
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/feed' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/feed' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/feed', () => {
    it('creates a feed purchase and returns 201 with totalCost', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify(validFeedBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-02-15');
      expect(body.feedType).toBe('Starter Mash');
      expect(body.quantityKg).toBe(50);
      expect(body.unitPrice).toBe(0.75);
      expect(body.totalCost).toBe(37.5); // 50 × 0.75
      expect(body.supplier).toBe('AgriSupply Co');
      expect(body.notes).toBe('Bulk purchase');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('FEED#2024-02-15#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('FEED#2024-02-15#test-uuid-1234');
      expect(record.totalCost).toBe(37.5);
    });

    it('creates a feed purchase with null optional fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify({
          date: '2024-02-15',
          feedType: 'Grower Pellets',
          quantityKg: 25,
          unitPrice: 1.2,
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.totalCost).toBe(30); // 25 × 1.2
      expect(body.supplier).toBeNull();
      expect(body.notes).toBeNull();
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for zero quantityKg', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify({ ...validFeedBody, quantityKg: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative unitPrice', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify({ ...validFeedBody, unitPrice: -5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify({ date: '2024-02-15' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify({ ...validFeedBody, date: '15-02-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for empty feedType', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/feed',
        body: JSON.stringify({ ...validFeedBody, feedType: '' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /batches/{batchId}/feed', () => {
    it('returns all feed purchases for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-02-10', feedType: 'Starter', quantityKg: 50, unitPrice: 0.75, totalCost: 37.5, supplier: 'Supplier A', notes: null, createdBy: 'user-123', createdAt: '2024-02-10T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-02-15', feedType: 'Grower', quantityKg: 100, unitPrice: 0.60, totalCost: 60, supplier: null, notes: 'Discount', createdBy: 'user-123', createdAt: '2024-02-15T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/feed' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.purchases).toHaveLength(2);
      expect(body.purchases[0].recordId).toBe('r1');
      expect(body.purchases[0].totalCost).toBe(37.5);
      expect(body.purchases[1].recordId).toBe('r2');
      expect(body.purchases[1].supplier).toBeNull();
      expect(body.purchases[1].notes).toBe('Discount');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'FEED#');
    });

    it('returns empty array when no feed purchases exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/feed' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.purchases).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown routes', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/feed' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for unmatched paths', async () => {
      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/unknown' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });
});
