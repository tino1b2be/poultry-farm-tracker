import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  SK: {
    meta: () => 'META',
    user: (userId: string) => `USER#${userId}`,
    house: (houseId: string) => `HOUSE#${houseId}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem, query } from '../shared/db';

function makeEvent(overrides: {
  method?: string;
  path?: string;
  userId?: string;
  email?: string;
  body?: string | null;
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', userId = 'user-123', email = 'test@example.com', body = null } = overrides;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: {
        jwt: { claims: { sub: userId, email } },
      },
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

describe('farmOnboard handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('POST /farms', () => {
    it('creates a farm and user profile, returns 201', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms',
        body: JSON.stringify({ name: 'My Farm', location: 'Mutare', contact: '+263771234567' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.farmId).toBeDefined();
      expect(body.name).toBe('My Farm');
      expect(body.createdAt).toBeDefined();

      // Should have called putItem three times: farm + user profile + default house
      expect(putItem).toHaveBeenCalledTimes(3);

      // First call: Farm record
      const farmRecord = vi.mocked(putItem).mock.calls[0][0];
      expect(farmRecord.PK).toMatch(/^FARM#/);
      expect(farmRecord.SK).toBe('META');
      expect(farmRecord.name).toBe('My Farm');
      expect(farmRecord.location).toBe('Mutare');
      expect(farmRecord.contact).toBe('+263771234567');
      expect(farmRecord.ownerId).toBe('user-123');

      // Second call: User Profile record
      const userRecord = vi.mocked(putItem).mock.calls[1][0];
      expect(userRecord.PK).toMatch(/^FARM#/);
      expect(userRecord.SK).toBe('USER#user-123');
      expect(userRecord.GSI1PK).toBe('USER#user-123');
      expect(userRecord.role).toBe('owner');
      expect(userRecord.farmId).toBe(body.farmId);

      // Third call: default House record
      const houseRecord = vi.mocked(putItem).mock.calls[2][0];
      expect(houseRecord.PK).toMatch(/^FARM#/);
      expect((houseRecord.SK as string)).toMatch(/^HOUSE#/);
      expect(houseRecord.name).toBe('Main House');
      expect(houseRecord.isDefault).toBe(true);
      expect(houseRecord.status).toBe('active');
      expect(houseRecord.farmId).toBe(body.farmId);

      // Response includes defaultHouseId
      expect(body.defaultHouseId).toBeDefined();
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms',
        body: JSON.stringify({ name: '' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);

      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);

      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 when body is empty', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms',
        body: '',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });

  describe('GET /farms/me', () => {
    it('returns empty farms array when user has no farm', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/farms/me' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.farms).toEqual([]);
    });

    it('returns farm metadata when user belongs to a farm', async () => {
      vi.mocked(query).mockResolvedValue([
        { farmId: 'farm-abc', role: 'owner', userId: 'user-123', email: 'test@example.com' },
      ]);
      vi.mocked(getItem).mockResolvedValue({
        farmId: 'farm-abc',
        name: 'Test Farm',
        location: 'Harare',
        contact: '+263770000000',
        ownerId: 'user-123',
        createdAt: '2024-01-01T00:00:00.000Z',
      });

      const event = makeEvent({ method: 'GET', path: '/farms/me' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.farms).toHaveLength(1);
      expect(body.farms[0].farmId).toBe('farm-abc');
      expect(body.farms[0].name).toBe('Test Farm');
      expect(body.farms[0].role).toBe('owner');

      // Verify GSI-1 query was called correctly
      expect(query).toHaveBeenCalledWith('USER#user-123', undefined, 'GSI1', 'GSI1PK', 'GSI1SK');
    });
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      const event = {
        requestContext: { http: { method: 'GET' } },
        rawPath: '/farms/me',
        body: null,
        headers: {},
        isBase64Encoded: false,
        routeKey: '',
        version: '2.0',
        rawQueryString: '',
      } as unknown as APIGatewayProxyEventV2;

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown routes', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/farms' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });
});
