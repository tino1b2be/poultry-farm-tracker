import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  SK: {
    inventory: (itemName: string, date: string, recordId: string) =>
      `INV#${itemName}#${date}#${recordId}`,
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

const validInventoryBody = {
  date: '2024-03-10',
  itemName: 'Layer Mash',
  quantityIn: 50,
  quantityUsed: 0,
  unit: 'kg' as const,
  notes: 'Purchased from supplier',
};

describe('inventory handler', () => {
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
    vi.mocked(query).mockResolvedValue([]);
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => {
        throw new Error('Missing JWT claims');
      });
      const event = makeEvent({ method: 'POST', path: '/farms/inventory' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/farms/inventory' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /farms/inventory', () => {
    it('creates an inventory entry with running balance and returns 201', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify(validInventoryBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.date).toBe('2024-03-10');
      expect(body.itemName).toBe('Layer Mash');
      expect(body.quantityIn).toBe(50);
      expect(body.quantityUsed).toBe(0);
      expect(body.unit).toBe('kg');
      expect(body.runningBalance).toBe(50);
      expect(body.notes).toBe('Purchased from supplier');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys (farm-level, not batch-level)
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc');
      expect(record.SK).toBe('INV#Layer Mash#2024-03-10#test-uuid-1234');
      expect(record.runningBalance).toBe(50);
    });

    it('calculates running balance from previous entries', async () => {
      // Simulate existing entries for the same item
      vi.mocked(query).mockResolvedValue([
        { itemName: 'Layer Mash', quantityIn: 100, quantityUsed: 30 },
        { itemName: 'Layer Mash', quantityIn: 50, quantityUsed: 20 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({
          date: '2024-03-15',
          itemName: 'Layer Mash',
          quantityIn: 0,
          quantityUsed: 10,
          unit: 'kg',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      // Previous balance: (100-30) + (50-20) = 100
      // New entry: +0 - 10 = -10
      // Running balance: 100 - 10 = 90
      expect(body.runningBalance).toBe(90);

      // Verify query was called with correct prefix for the item
      expect(query).toHaveBeenCalledWith('FARM#farm-abc', 'INV#Layer Mash#');
    });

    it('includes warning when running balance goes negative', async () => {
      vi.mocked(query).mockResolvedValue([
        { itemName: 'Antibiotics', quantityIn: 5, quantityUsed: 3 },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({
          date: '2024-03-15',
          itemName: 'Antibiotics',
          quantityIn: 0,
          quantityUsed: 10,
          unit: 'pieces',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      // Previous: 5-3 = 2, new: 0-10 = -10, total = -8
      expect(body.runningBalance).toBe(-8);
      expect(body.warning).toContain('negative');
    });

    it('still saves record when balance is negative (warning only)', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({
          date: '2024-03-10',
          itemName: 'Vitamins',
          quantityIn: 0,
          quantityUsed: 5,
          unit: 'pieces',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.runningBalance).toBe(-5);
      expect(body.warning).toBeDefined();

      // Record should still be saved
      expect(putItem).toHaveBeenCalledTimes(1);
    });

    it('creates entry with null optional fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({
          date: '2024-03-10',
          itemName: 'Feed',
          quantityIn: 20,
          quantityUsed: 0,
          unit: 'bags',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.notes).toBeNull();
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({ date: '2024-03-10' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for empty item name', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({ ...validInventoryBody, itemName: '' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative quantityIn', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({ ...validInventoryBody, quantityIn: -5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative quantityUsed', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({ ...validInventoryBody, quantityUsed: -3 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid unit', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({ ...validInventoryBody, unit: 'gallons' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/inventory',
        body: JSON.stringify({ ...validInventoryBody, date: '10-03-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('accepts all valid units', async () => {
      const units = ['kg', 'L', 'pieces', 'bags'];
      for (const unit of units) {
        vi.clearAllMocks();
        vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
        vi.mocked(getUserProfile).mockResolvedValue({
          userId: 'user-123',
          email: 'test@example.com',
          name: 'Test User',
          role: 'operator',
          farmId: 'farm-abc',
        });
        vi.mocked(query).mockResolvedValue([]);

        const event = makeEvent({
          method: 'POST',
          path: '/farms/inventory',
          body: JSON.stringify({ ...validInventoryBody, unit }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);
      }
    });
  });

  describe('GET /farms/inventory', () => {
    it('returns inventory items grouped by name with current balances', async () => {
      vi.mocked(query).mockResolvedValue([
        {
          recordId: 'r1', itemName: 'Layer Mash', date: '2024-03-05',
          quantityIn: 100, quantityUsed: 0, unit: 'kg', runningBalance: 100,
          notes: null, createdBy: 'user-123', createdAt: '2024-03-05T10:00:00Z',
        },
        {
          recordId: 'r2', itemName: 'Layer Mash', date: '2024-03-10',
          quantityIn: 0, quantityUsed: 30, unit: 'kg', runningBalance: 70,
          notes: 'Used for feeding', createdBy: 'user-123', createdAt: '2024-03-10T10:00:00Z',
        },
        {
          recordId: 'r3', itemName: 'Antibiotics', date: '2024-03-08',
          quantityIn: 10, quantityUsed: 0, unit: 'pieces', runningBalance: 10,
          notes: null, createdBy: 'user-123', createdAt: '2024-03-08T10:00:00Z',
        },
      ]);

      const event = makeEvent({ method: 'GET', path: '/farms/inventory' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.inventory).toHaveLength(2);

      const layerMash = body.inventory.find((i: any) => i.itemName === 'Layer Mash');
      expect(layerMash).toBeDefined();
      expect(layerMash.currentBalance).toBe(70); // 100 - 30
      expect(layerMash.unit).toBe('kg');
      expect(layerMash.entries).toHaveLength(2);

      const antibiotics = body.inventory.find((i: any) => i.itemName === 'Antibiotics');
      expect(antibiotics).toBeDefined();
      expect(antibiotics.currentBalance).toBe(10);
      expect(antibiotics.unit).toBe('pieces');
      expect(antibiotics.entries).toHaveLength(1);

      expect(query).toHaveBeenCalledWith('FARM#farm-abc', 'INV#');
    });

    it('returns empty array when no inventory exists', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/farms/inventory' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.inventory).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/farms/inventory' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for unmatched paths', async () => {
      const event = makeEvent({ method: 'GET', path: '/farms/unknown' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });
});
