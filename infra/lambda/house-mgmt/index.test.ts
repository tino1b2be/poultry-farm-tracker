import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  SK: {
    house: (houseId: string) => `HOUSE#${houseId}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
  updateItem: vi.fn(),
}));

vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem, query, updateItem } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

function makeEvent(o: {
  method?: string;
  path?: string;
  body?: string | null;
  userId?: string;
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', body = null, userId = 'user-1' } = o;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: { jwt: { claims: { sub: userId, email: 'u@example.com' } } },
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

const validHouseBody = {
  name: 'North Pen',
  description: 'Layer house near entrance',
  startDate: '2024-06-01',
  notes: null,
};

describe('houseMgmt handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-1', email: 'u@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1',
      email: 'u@example.com',
      name: 'Test User',
      role: 'owner',
      farmId: 'farm-1',
    });
  });

  describe('auth', () => {
    it('returns 401 when JWT claims missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('nope'); });
      const res = (await handler(makeEvent({ method: 'GET', path: '/houses' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const res = (await handler(makeEvent({ method: 'GET', path: '/houses' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(403);
    });
  });

  describe('POST /houses', () => {
    it('owner creates a house and gets 201', async () => {
      const res = (await handler(makeEvent({
        method: 'POST',
        path: '/houses',
        body: JSON.stringify(validHouseBody),
      }))) as APIGatewayProxyStructuredResultV2;

      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.body as string);
      expect(body.houseId).toBeDefined();
      expect(body.name).toBe('North Pen');
      expect(body.isDefault).toBe(false);
      expect(body.status).toBe('active');

      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-1');
      expect((record.SK as string)).toMatch(/^HOUSE#/);
      expect(record.isMolting).toBe(false);
      expect(record.moltStartDate).toBeNull();
      expect(record.lightingHoursTarget).toBeNull();
    });

    it('non-owner is forbidden', async () => {
      vi.mocked(getUserProfile).mockResolvedValue({
        userId: 'user-1', email: 'u@example.com', name: 'T', role: 'operator', farmId: 'farm-1',
      });
      const res = (await handler(makeEvent({
        method: 'POST',
        path: '/houses',
        body: JSON.stringify(validHouseBody),
      }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(403);
    });

    it('returns 400 for invalid body', async () => {
      const res = (await handler(makeEvent({
        method: 'POST',
        path: '/houses',
        body: JSON.stringify({ name: '' }),
      }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /houses', () => {
    it('returns active and archived houses separately', async () => {
      vi.mocked(query).mockResolvedValue([
        { houseId: 'h1', farmId: 'farm-1', name: 'Main House', status: 'active', isDefault: true, startDate: '2024-01-01' },
        { houseId: 'h2', farmId: 'farm-1', name: 'Old House', status: 'archived', isDefault: false, startDate: '2023-01-01' },
      ]);
      const res = (await handler(makeEvent({ method: 'GET', path: '/houses' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body as string);
      expect(body.active).toHaveLength(1);
      expect(body.archived).toHaveLength(1);
      expect(body.active[0].isDefault).toBe(true);
      expect(query).toHaveBeenCalledWith('FARM#farm-1', 'HOUSE#');
    });
  });

  describe('GET /houses/{id}', () => {
    it('returns a house when it exists', async () => {
      vi.mocked(getItem).mockResolvedValue({
        houseId: 'h1', farmId: 'farm-1', name: 'Main House', status: 'active',
        isDefault: true, startDate: '2024-01-01',
      });
      const res = (await handler(makeEvent({ method: 'GET', path: '/houses/h1' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body as string);
      expect(body.houseId).toBe('h1');
    });

    it('returns 404 when house not found', async () => {
      vi.mocked(getItem).mockResolvedValue(null);
      const res = (await handler(makeEvent({ method: 'GET', path: '/houses/missing' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(404);
    });
  });

  describe('PUT /houses/{id}', () => {
    it('owner updates a house', async () => {
      vi.mocked(getItem).mockResolvedValue({ houseId: 'h1', name: 'Old' });
      vi.mocked(updateItem).mockResolvedValue({ houseId: 'h1', name: 'New Name', status: 'active' });

      const res = (await handler(makeEvent({
        method: 'PUT',
        path: '/houses/h1',
        body: JSON.stringify({ name: 'New Name' }),
      }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(200);
      expect(updateItem).toHaveBeenCalledWith('FARM#farm-1', 'HOUSE#h1', { name: 'New Name' });
    });

    it('non-owner is forbidden', async () => {
      vi.mocked(getUserProfile).mockResolvedValue({
        userId: 'user-1', email: 'u@example.com', name: 'T', role: 'operator', farmId: 'farm-1',
      });
      const res = (await handler(makeEvent({
        method: 'PUT',
        path: '/houses/h1',
        body: JSON.stringify({ name: 'X' }),
      }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(403);
    });

    it('returns 400 when no update fields provided', async () => {
      vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
      const res = (await handler(makeEvent({
        method: 'PUT',
        path: '/houses/h1',
        body: JSON.stringify({}),
      }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(400);
    });
  });

  describe('DELETE /houses/{id} (archive)', () => {
    it('archives a non-default house', async () => {
      vi.mocked(getItem).mockResolvedValue({ houseId: 'h1', status: 'active', isDefault: false });
      const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(200);
      expect(updateItem).toHaveBeenCalledWith('FARM#farm-1', 'HOUSE#h1', { status: 'archived' });
    });

    it('refuses to archive default house when other active houses exist', async () => {
      vi.mocked(getItem).mockResolvedValue({ houseId: 'h1', status: 'active', isDefault: true });
      vi.mocked(query).mockResolvedValue([
        { houseId: 'h1', status: 'active', isDefault: true },
        { houseId: 'h2', status: 'active', isDefault: false },
      ]);
      const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body as string);
      expect(body.error).toBe('DEFAULT_HOUSE_PROTECTED');
    });

    it('allows archiving the default house when no other active houses exist', async () => {
      vi.mocked(getItem).mockResolvedValue({ houseId: 'h1', status: 'active', isDefault: true });
      vi.mocked(query).mockResolvedValue([
        { houseId: 'h1', status: 'active', isDefault: true },
      ]);
      const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(200);
    });

    it('returns 404 when house not found', async () => {
      vi.mocked(getItem).mockResolvedValue(null);
      const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/missing' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(404);
    });

    it('returns 400 when already archived', async () => {
      vi.mocked(getItem).mockResolvedValue({ houseId: 'h1', status: 'archived', isDefault: false });
      const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1' }))) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(400);
    });
  });
});
