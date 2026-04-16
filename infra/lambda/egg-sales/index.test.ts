import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    eggSale: (date: string, recordId: string) => `EGGSALE#${date}#${recordId}`,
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

const validEggSaleBody = {
  date: '2024-04-10',
  buyerName: 'Egg Buyer',
  cratesSold: 5,
  pricePerCrate: 12.5,
  paymentMethod: 'cash' as const,
  notes: 'Weekly delivery',
};

describe('eggSales handler', () => {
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
    // Default: layer batch
    vi.mocked(getItem).mockResolvedValue({ flockType: 'layer', birdsStocked: 200 });
    vi.mocked(query).mockResolvedValue([]);
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/egg-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/egg-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/egg-sales', () => {
    it('creates an egg sale and returns 201 with totalRevenue', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify(validEggSaleBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-04-10');
      expect(body.buyerName).toBe('Egg Buyer');
      expect(body.cratesSold).toBe(5);
      expect(body.pricePerCrate).toBe(12.5);
      expect(body.totalRevenue).toBe(62.5); // 5 × 12.5
      expect(body.paymentMethod).toBe('cash');
      expect(body.notes).toBe('Weekly delivery');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('EGGSALE#2024-04-10#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('EGGSALE#2024-04-10#test-uuid-1234');
      expect(record.totalRevenue).toBe(62.5);
    });

    it('rejects egg sale for broiler batch with 400', async () => {
      vi.mocked(getItem).mockResolvedValue({ flockType: 'broiler', birdsStocked: 100 });

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify(validEggSaleBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);

      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_FLOCK_TYPE');
      expect(body.message).toContain('layer');
      expect(putItem).not.toHaveBeenCalled();
    });

    it('returns 400 when batch is not found', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify(validEggSaleBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);

      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('BATCH_NOT_FOUND');
      expect(putItem).not.toHaveBeenCalled();
    });

    it('creates an egg sale with null optional fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({
          date: '2024-04-10',
          buyerName: 'Jane',
          cratesSold: 3,
          pricePerCrate: 10,
          paymentMethod: 'mobile_money',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.totalRevenue).toBe(30); // 3 × 10
      expect(body.notes).toBeNull();
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for zero cratesSold', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({ ...validEggSaleBody, cratesSold: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative pricePerCrate', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({ ...validEggSaleBody, pricePerCrate: -5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({ date: '2024-04-10' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({ ...validEggSaleBody, date: '10-04-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for empty buyerName', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({ ...validEggSaleBody, buyerName: '' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid paymentMethod', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/egg-sales',
        body: JSON.stringify({ ...validEggSaleBody, paymentMethod: 'bitcoin' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /batches/{batchId}/egg-sales', () => {
    it('returns all egg sales for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-04-05', buyerName: 'Alice', cratesSold: 3, pricePerCrate: 10, totalRevenue: 30, paymentMethod: 'cash', notes: null, createdBy: 'user-123', createdAt: '2024-04-05T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-04-10', buyerName: 'Bob', cratesSold: 8, pricePerCrate: 12, totalRevenue: 96, paymentMethod: 'mobile_money', notes: 'Bulk order', createdBy: 'user-123', createdAt: '2024-04-10T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/egg-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.sales).toHaveLength(2);
      expect(body.sales[0].recordId).toBe('r1');
      expect(body.sales[0].totalRevenue).toBe(30);
      expect(body.sales[1].recordId).toBe('r2');
      expect(body.sales[1].notes).toBe('Bulk order');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'EGGSALE#');
    });

    it('returns empty array when no egg sales exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/egg-sales' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.sales).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/egg-sales' });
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
