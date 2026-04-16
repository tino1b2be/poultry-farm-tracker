import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  SK: {
    user: (userId: string) => `USER#${userId}`,
    invite: (code: string) => `INVITE#${code}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler, redeemInviteCode } from './index';
import { putItem, getItem, query, updateItem, deleteItem } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

function makeEvent(overrides: {
  method?: string;
  path?: string;
  userId?: string;
  email?: string;
  body?: string | null;
}): APIGatewayProxyEventV2 {
  const {
    method = 'GET',
    path = '/',
    userId = 'owner-123',
    email = 'owner@example.com',
    body = null,
  } = overrides;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: { jwt: { claims: { sub: userId, email } } },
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

describe('teamMgmt handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({
      userId: 'owner-123',
      email: 'owner@example.com',
    });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'owner-123',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'owner',
      farmId: 'farm-abc',
    });
  });

  describe('POST /farms/invites', () => {
    it('generates an invite code and returns 201', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/invites',
        body: JSON.stringify({ role: 'operator' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.inviteCode).toBeDefined();
      expect(body.inviteCode).toHaveLength(8);
      expect(body.inviteCode).toMatch(/^[A-Z0-9]{8}$/);
      expect(body.inviteLink).toContain(body.inviteCode);
      expect(body.expiresAt).toBeDefined();
      expect(body.role).toBe('operator');

      // Verify invite record was saved
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc');
      expect(record.SK).toMatch(/^INVITE#[A-Z0-9]{8}$/);
      expect(record.GSI1PK).toMatch(/^INVITE#[A-Z0-9]{8}$/);
      expect(record.GSI1SK).toBe('FARM#farm-abc');
      expect(record.role).toBe('operator');
      expect(record.used).toBe(false);
      expect(record.expiresAt).toBeDefined();
    });

    it('returns 201 for viewer role', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/invites',
        body: JSON.stringify({ role: 'viewer' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);
      const body = JSON.parse(result.body as string);
      expect(body.role).toBe('viewer');
    });

    it('returns 400 for invalid role', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/invites',
        body: JSON.stringify({ role: 'admin' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for missing body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/invites',
        body: '',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 403 for non-owner', async () => {
      vi.mocked(getUserProfile).mockResolvedValue({
        userId: 'op-123',
        email: 'op@example.com',
        name: 'Operator',
        role: 'operator',
        farmId: 'farm-abc',
      });

      const event = makeEvent({
        method: 'POST',
        path: '/farms/invites',
        body: JSON.stringify({ role: 'viewer' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });

    it('sets expiresAt to 7 days from now', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/invites',
        body: JSON.stringify({ role: 'operator' }),
      });

      const before = Date.now();
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const after = Date.now();

      const body = JSON.parse(result.body as string);
      const expiresAt = new Date(body.expiresAt).getTime();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

      expect(expiresAt).toBeGreaterThanOrEqual(before + sevenDaysMs - 1000);
      expect(expiresAt).toBeLessThanOrEqual(after + sevenDaysMs + 1000);
    });
  });

  describe('GET /farms/team', () => {
    it('returns team member list', async () => {
      vi.mocked(query).mockResolvedValue([
        {
          userId: 'owner-123',
          name: 'Owner',
          email: 'owner@example.com',
          role: 'owner',
          joinDate: '2024-01-01T00:00:00.000Z',
        },
        {
          userId: 'op-456',
          name: 'Operator',
          email: 'op@example.com',
          role: 'operator',
          joinDate: '2024-02-01T00:00:00.000Z',
        },
      ]);

      const event = makeEvent({ method: 'GET', path: '/farms/team' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.members).toHaveLength(2);
      expect(body.members[0].userId).toBe('owner-123');
      expect(body.members[1].role).toBe('operator');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc', 'USER#');
    });

    it('returns empty list when no team members', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/farms/team' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.members).toEqual([]);
    });

    it('returns 403 for non-owner', async () => {
      vi.mocked(getUserProfile).mockResolvedValue({
        userId: 'viewer-123',
        email: 'v@example.com',
        name: 'Viewer',
        role: 'viewer',
        farmId: 'farm-abc',
      });

      const event = makeEvent({ method: 'GET', path: '/farms/team' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('PUT /farms/team/{userId}', () => {
    it('updates team member role from operator to viewer', async () => {
      vi.mocked(getItem).mockResolvedValue({
        userId: 'op-456',
        role: 'operator',
        farmId: 'farm-abc',
      });
      vi.mocked(updateItem).mockResolvedValue({ role: 'viewer' });

      const event = makeEvent({
        method: 'PUT',
        path: '/farms/team/op-456',
        body: JSON.stringify({ role: 'viewer' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.userId).toBe('op-456');
      expect(body.role).toBe('viewer');
      expect(body.updated).toBe(true);

      expect(updateItem).toHaveBeenCalledWith('FARM#farm-abc', 'USER#op-456', {
        role: 'viewer',
      });
    });

    it('rejects role change for owner', async () => {
      vi.mocked(getItem).mockResolvedValue({
        userId: 'owner-123',
        role: 'owner',
        farmId: 'farm-abc',
      });

      const event = makeEvent({
        method: 'PUT',
        path: '/farms/team/owner-123',
        body: JSON.stringify({ role: 'viewer' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
      expect(updateItem).not.toHaveBeenCalled();
    });

    it('returns 404 for non-existent user', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({
        method: 'PUT',
        path: '/farms/team/unknown-user',
        body: JSON.stringify({ role: 'viewer' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(404);
    });

    it('returns 400 for invalid role value', async () => {
      vi.mocked(getItem).mockResolvedValue({
        userId: 'op-456',
        role: 'operator',
        farmId: 'farm-abc',
      });

      const event = makeEvent({
        method: 'PUT',
        path: '/farms/team/op-456',
        body: JSON.stringify({ role: 'owner' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 403 for non-owner caller', async () => {
      vi.mocked(getUserProfile).mockResolvedValue({
        userId: 'op-123',
        email: 'op@example.com',
        name: 'Operator',
        role: 'operator',
        farmId: 'farm-abc',
      });

      const event = makeEvent({
        method: 'PUT',
        path: '/farms/team/viewer-789',
        body: JSON.stringify({ role: 'operator' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('DELETE /farms/team/{userId}', () => {
    it('removes a team member', async () => {
      vi.mocked(getItem).mockResolvedValue({
        userId: 'op-456',
        role: 'operator',
        farmId: 'farm-abc',
      });

      const event = makeEvent({ method: 'DELETE', path: '/farms/team/op-456' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.userId).toBe('op-456');
      expect(body.removed).toBe(true);

      expect(deleteItem).toHaveBeenCalledWith('FARM#farm-abc', 'USER#op-456');
    });

    it('rejects removal of owner', async () => {
      vi.mocked(getItem).mockResolvedValue({
        userId: 'owner-123',
        role: 'owner',
        farmId: 'farm-abc',
      });

      const event = makeEvent({ method: 'DELETE', path: '/farms/team/owner-123' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(403);
      expect(deleteItem).not.toHaveBeenCalled();
    });

    it('returns 404 for non-existent user', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({ method: 'DELETE', path: '/farms/team/unknown' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(404);
    });

    it('returns 403 for non-owner caller', async () => {
      vi.mocked(getUserProfile).mockResolvedValue({
        userId: 'viewer-123',
        email: 'v@example.com',
        name: 'Viewer',
        role: 'viewer',
        farmId: 'farm-abc',
      });

      const event = makeEvent({ method: 'DELETE', path: '/farms/team/op-456' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /farms/join (invite redemption)', () => {
    beforeEach(() => {
      // For join, user has no profile yet
      vi.mocked(extractClaims).mockReturnValue({
        userId: 'new-user-789',
        email: 'new@example.com',
      });
    });

    it('redeems a valid invite code and creates user profile', async () => {
      const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
      vi.mocked(query).mockResolvedValue([
        {
          code: 'ABCD1234',
          role: 'operator',
          used: false,
          expiresAt: futureDate,
          GSI1SK: 'FARM#farm-abc',
          createdBy: 'owner-123',
        },
      ]);
      vi.mocked(updateItem).mockResolvedValue({});

      const event = makeEvent({
        method: 'POST',
        path: '/farms/join',
        userId: 'new-user-789',
        email: 'new@example.com',
        body: JSON.stringify({ code: 'ABCD1234', name: 'New User' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.farmId).toBe('farm-abc');
      expect(body.role).toBe('operator');
      expect(body.joined).toBe(true);

      // Verify user profile was created
      expect(putItem).toHaveBeenCalledTimes(1);
      const userRecord = vi.mocked(putItem).mock.calls[0][0];
      expect(userRecord.PK).toBe('FARM#farm-abc');
      expect(userRecord.SK).toBe('USER#new-user-789');
      expect(userRecord.GSI1PK).toBe('USER#new-user-789');
      expect(userRecord.role).toBe('operator');
      expect(userRecord.name).toBe('New User');

      // Verify invite was marked as used
      expect(updateItem).toHaveBeenCalledWith('FARM#farm-abc', 'INVITE#ABCD1234', {
        used: true,
        usedBy: 'new-user-789',
      });
    });

    it('rejects expired invite code', async () => {
      const pastDate = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
      vi.mocked(query).mockResolvedValue([
        {
          code: 'EXPIRED1',
          role: 'viewer',
          used: false,
          expiresAt: pastDate,
          GSI1SK: 'FARM#farm-abc',
        },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/farms/join',
        body: JSON.stringify({ code: 'EXPIRED1' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_INVITE_CODE');
      expect(putItem).not.toHaveBeenCalled();
    });

    it('rejects already-used invite code', async () => {
      const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
      vi.mocked(query).mockResolvedValue([
        {
          code: 'USED1234',
          role: 'operator',
          used: true,
          usedBy: 'someone-else',
          expiresAt: futureDate,
          GSI1SK: 'FARM#farm-abc',
        },
      ]);

      const event = makeEvent({
        method: 'POST',
        path: '/farms/join',
        body: JSON.stringify({ code: 'USED1234' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_INVITE_CODE');
    });

    it('rejects non-existent invite code', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({
        method: 'POST',
        path: '/farms/join',
        body: JSON.stringify({ code: 'NOTFOUND' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_INVITE_CODE');
    });

    it('returns 400 when code is missing from body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/farms/join',
        body: JSON.stringify({ name: 'No Code' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('uppercases the invite code for lookup', async () => {
      const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
      vi.mocked(query).mockResolvedValue([
        {
          code: 'ABCD1234',
          role: 'viewer',
          used: false,
          expiresAt: futureDate,
          GSI1SK: 'FARM#farm-abc',
        },
      ]);
      vi.mocked(updateItem).mockResolvedValue({});

      const event = makeEvent({
        method: 'POST',
        path: '/farms/join',
        body: JSON.stringify({ code: 'abcd1234' }),
      });

      await handler(event);

      expect(query).toHaveBeenCalledWith(
        'INVITE#ABCD1234',
        undefined,
        'GSI1',
        'GSI1PK',
        'GSI1SK',
      );
    });
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => {
        throw new Error('Missing JWT claims');
      });

      const event = makeEvent({ method: 'GET', path: '/farms/team' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown routes', async () => {
      const event = makeEvent({ method: 'PATCH', path: '/farms/team' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });
});
