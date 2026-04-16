import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    birdSale: (date: string, recordId: string) => `BIRDSALE#${date}#${recordId}`,
    batch: (batchId: string) => `BATCH#${batchId}`,
  },
  putItem: vi.fn(),
  query: vi.fn(),
  getItem: vi.fn(),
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
import { putItem, query, getItem } from '../shared/db';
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

const validBirdSaleBody = {
  date: '2024-03-10',
  buyerName: 'John Buyer',
  quantitySold: 20,
  pricePerBird: 8.5,
  paymentMethod: 'cash' as const,
  notes: 'Market day sale',
};

describe('birdSales handler', () => {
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
    // Default: batch with 100 birds stocked, no mortality
    vi.mocked(getItem).mockResolvedValue({ birdsStocked: 100 });
    vi.mocked(query).mockResolvedValue([]);
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/bird-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/bird-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/bird-sales', () => {
    it('creates a bird sale and returns 201 with totalRevenue and liveBirdCount', async () => {
      // query is called twice: once for DAILY# (mortality), once for putItem
      // First call for DAILY# entries (mortality computation)
      vi.mocked(query).mockResolvedValueOnce([
        { mortalityCount: 5 },
        { mortalityCount: 3 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify(validBirdSaleBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-03-10');
      expect(body.buyerName).toBe('John Buyer');
      expect(body.quantitySold).toBe(20);
      expect(body.pricePerBird).toBe(8.5);
      expect(body.totalRevenue).toBe(170); // 20 × 8.5
      expect(body.liveBirdCount).toBe(92); // 100 - 5 - 3
      expect(body.paymentMethod).toBe('cash');
      expect(body.notes).toBe('Market day sale');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();
      expect(body.warning).toBeUndefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('BIRDSALE#2024-03-10#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('BIRDSALE#2024-03-10#test-uuid-1234');
      expect(record.totalRevenue).toBe(170);
    });

    it('includes warning when quantitySold exceeds liveBirdCount', async () => {
      // Batch has 100 birds, 90 died → liveBirdCount = 10
      vi.mocked(query).mockResolvedValueOnce([
        { mortalityCount: 90 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ ...validBirdSaleBody, quantitySold: 15 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.liveBirdCount).toBe(10);
      expect(body.warning).toBe('Warning: quantity sold (15) exceeds current live bird count (10)');
      // Record should still be saved
      expect(putItem).toHaveBeenCalledTimes(1);
    });

    it('creates a bird sale with null optional fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({
          date: '2024-03-10',
          buyerName: 'Jane',
          quantitySold: 5,
          pricePerBird: 10,
          paymentMethod: 'mobile_money',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.totalRevenue).toBe(50); // 5 × 10
      expect(body.notes).toBeNull();
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for zero quantitySold', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ ...validBirdSaleBody, quantitySold: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative pricePerBird', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ ...validBirdSaleBody, pricePerBird: -5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ date: '2024-03-10' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ ...validBirdSaleBody, date: '10-03-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for empty buyerName', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ ...validBirdSaleBody, buyerName: '' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid paymentMethod', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify({ ...validBirdSaleBody, paymentMethod: 'bitcoin' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('handles batch with no metadata gracefully (0 birds stocked)', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/bird-sales',
        body: JSON.stringify(validBirdSaleBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.liveBirdCount).toBe(0);
      expect(body.warning).toContain('exceeds current live bird count (0)');
    });
  });

  describe('GET /batches/{batchId}/bird-sales', () => {
    it('returns all bird sales for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-03-05', buyerName: 'Alice', quantitySold: 10, pricePerBird: 8, totalRevenue: 80, paymentMethod: 'cash', notes: null, createdBy: 'user-123', createdAt: '2024-03-05T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-03-10', buyerName: 'Bob', quantitySold: 20, pricePerBird: 9, totalRevenue: 180, paymentMethod: 'mobile_money', notes: 'Bulk', createdBy: 'user-123', createdAt: '2024-03-10T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/bird-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.sales).toHaveLength(2);
      expect(body.sales[0].recordId).toBe('r1');
      expect(body.sales[0].totalRevenue).toBe(80);
      expect(body.sales[1].recordId).toBe('r2');
      expect(body.sales[1].notes).toBe('Bulk');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'BIRDSALE#');
    });

    it('returns empty array when no bird sales exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/bird-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.sales).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/bird-sales' });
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
