import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    homeUse: (date: string, recordId: string) => `HOMEUSE#${date}#${recordId}`,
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

const validBirdHomeUse = {
  date: '2024-03-15',
  type: 'bird' as const,
  quantity: 2,
  reason: 'family_meal' as const,
  notes: 'Sunday lunch',
};

const validEggHomeUse = {
  date: '2024-03-15',
  type: 'eggs' as const,
  quantity: 3,
  reason: 'gift' as const,
  notes: null,
};

describe('homeUse handler', () => {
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
    // Default: no sales exist
    vi.mocked(query).mockResolvedValue([]);
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/home-use' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/home-use' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/home-use', () => {
    it('creates bird home use with market value from average bird sale price', async () => {
      // First query call: BIRDSALE# records for avg price
      vi.mocked(query).mockResolvedValueOnce([
        { totalRevenue: 80, quantitySold: 10 },
        { totalRevenue: 180, quantitySold: 20 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify(validBirdHomeUse),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.type).toBe('bird');
      expect(body.quantity).toBe(2);
      // avg price = (80 + 180) / (10 + 20) = 260/30 ≈ 8.6667
      // marketValue = 2 × 8.6667 ≈ 17.3333
      const avgPrice = 260 / 30;
      expect(body.marketValue).toBeCloseTo(2 * avgPrice, 4);
      expect(body.reason).toBe('family_meal');
      expect(body.notes).toBe('Sunday lunch');
      expect(body.createdBy).toBe('user-123');

      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('HOMEUSE#2024-03-15#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('HOMEUSE#2024-03-15#test-uuid-1234');
    });

    it('creates egg home use with market value from average egg sale price', async () => {
      // First query call: EGGSALE# records for avg price
      vi.mocked(query).mockResolvedValueOnce([
        { totalRevenue: 50, cratesSold: 5 },
        { totalRevenue: 100, cratesSold: 10 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify(validEggHomeUse),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.type).toBe('eggs');
      expect(body.quantity).toBe(3);
      // avg price = (50 + 100) / (5 + 10) = 150/15 = 10
      // marketValue = 3 × 10 = 30
      expect(body.marketValue).toBe(30);
    });

    it('uses estimatedPrice when no prior bird sales exist', async () => {
      // No bird sales
      vi.mocked(query).mockResolvedValueOnce([]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, estimatedPrice: 7.5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      // marketValue = 2 × 7.5 = 15
      expect(body.marketValue).toBe(15);
    });

    it('uses estimatedPrice when no prior egg sales exist', async () => {
      vi.mocked(query).mockResolvedValueOnce([]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validEggHomeUse, estimatedPrice: 12 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      // marketValue = 3 × 12 = 36
      expect(body.marketValue).toBe(36);
    });

    it('returns 400 when no sales exist and estimatedPrice is missing', async () => {
      vi.mocked(query).mockResolvedValueOnce([]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify(validBirdHomeUse),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);

      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('ESTIMATED_PRICE_REQUIRED');
    });

    it('returns 400 when no sales exist and estimatedPrice is zero', async () => {
      vi.mocked(query).mockResolvedValueOnce([]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, estimatedPrice: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);

      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('ESTIMATED_PRICE_REQUIRED');
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for zero quantity', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, quantity: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative quantity', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, quantity: -3 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid type', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, type: 'fish' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid reason', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, reason: 'party' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, date: '15-03-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ date: '2024-03-15' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('creates home use with null optional fields', async () => {
      vi.mocked(query).mockResolvedValueOnce([
        { totalRevenue: 100, quantitySold: 10 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({
          date: '2024-03-15',
          type: 'bird',
          quantity: 1,
          reason: 'other',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.marketValue).toBe(10); // 1 × (100/10)
      expect(body.notes).toBeNull();
    });

    it('ignores estimatedPrice when prior sales exist', async () => {
      // Bird sales exist with avg price = 8
      vi.mocked(query).mockResolvedValueOnce([
        { totalRevenue: 80, quantitySold: 10 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/home-use',
        body: JSON.stringify({ ...validBirdHomeUse, estimatedPrice: 100 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      // Should use avg price (8), not estimatedPrice (100)
      expect(body.marketValue).toBe(16); // 2 × 8
    });
  });

  describe('GET /batches/{batchId}/home-use', () => {
    it('returns all home use records for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-03-10', type: 'bird', quantity: 2, reason: 'family_meal', marketValue: 16, notes: null, createdBy: 'user-123', createdAt: '2024-03-10T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-03-15', type: 'eggs', quantity: 3, reason: 'gift', marketValue: 30, notes: 'For neighbor', createdBy: 'user-123', createdAt: '2024-03-15T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/home-use' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.records).toHaveLength(2);
      expect(body.records[0].recordId).toBe('r1');
      expect(body.records[0].type).toBe('bird');
      expect(body.records[0].marketValue).toBe(16);
      expect(body.records[1].recordId).toBe('r2');
      expect(body.records[1].notes).toBe('For neighbor');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'HOMEUSE#');
    });

    it('returns empty array when no home use records exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/home-use' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.records).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/home-use' });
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
