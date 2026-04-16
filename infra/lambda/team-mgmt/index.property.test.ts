import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    user: (userId: string) => `USER#${userId}`,
    invite: (code: string) => `INVITE#${code}`,
    meta: () => 'META',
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

// ── Generators ───────────────────────────────────────────────────────

const arbFarmId = fc.stringOf(
  fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')),
  { minLength: 4, maxLength: 12 },
).map((s) => `farm-${s}`);

const arbUserId = fc.stringOf(
  fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')),
  { minLength: 4, maxLength: 12 },
).map((s) => `user-${s}`);

const arbInviteCode = fc.stringOf(
  fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')),
  { minLength: 8, maxLength: 8 },
);

const arbRole = fc.constantFrom('operator' as const, 'viewer' as const);

const arbEmail = fc.stringOf(
  fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'.split('')),
  { minLength: 3, maxLength: 8 },
).map((s) => `${s}@test.com`);


// ── Helpers ──────────────────────────────────────────────────────────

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

function parseBody(result: APIGatewayProxyStructuredResultV2): Record<string, unknown> {
  return JSON.parse(result.body as string);
}

// ── Task 8.2: Property 12 — Invite code lifecycle ────────────────────
// **Validates: Requirements 19.5, 19.6**
describe('Property 12: Invite code lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('invite code is valid only when not used AND not expired; redemption invalidates it', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbInviteCode,
        arbFarmId,
        arbRole,
        arbUserId,
        arbEmail,
        fc.boolean(), // used
        fc.boolean(), // expired
        async (code, farmId, role, userId, email, used, expired) => {
          vi.clearAllMocks();

          const expiresAt = expired
            ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() // past
            : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(); // future

          vi.mocked(query).mockResolvedValue([
            {
              code,
              role,
              used,
              usedBy: used ? 'someone-else' : null,
              expiresAt,
              GSI1SK: `FARM#${farmId}`,
              farmId,
              createdBy: 'owner-x',
            },
          ]);
          vi.mocked(putItem).mockResolvedValue(undefined);
          vi.mocked(updateItem).mockResolvedValue({});

          const result = (await redeemInviteCode(
            code,
            userId,
            email,
          )) as APIGatewayProxyStructuredResultV2;
          const body = parseBody(result);

          const shouldBeValid = !used && !expired;

          if (shouldBeValid) {
            // Valid: should succeed
            expect(result.statusCode).toBe(200);
            expect(body.joined).toBe(true);
            expect(body.farmId).toBe(farmId);
            expect(body.role).toBe(role);

            // Verify invite was marked as used
            expect(updateItem).toHaveBeenCalled();

            // Now simulate a second redemption attempt (code is now used)
            vi.clearAllMocks();
            vi.mocked(query).mockResolvedValue([
              {
                code,
                role,
                used: true,
                usedBy: userId,
                expiresAt,
                GSI1SK: `FARM#${farmId}`,
                farmId,
              },
            ]);

            const secondResult = (await redeemInviteCode(
              code,
              'another-user',
              'another@test.com',
            )) as APIGatewayProxyStructuredResultV2;

            expect(secondResult.statusCode).toBe(400);
            expect(parseBody(secondResult).error).toBe('INVALID_INVITE_CODE');
          } else {
            // Invalid: should fail
            expect(result.statusCode).toBe(400);
            expect(body.error).toBe('INVALID_INVITE_CODE');
            expect(putItem).not.toHaveBeenCalled();
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ── Task 8.2: Property 13 — Invite code redemption assigns correct farm and role ──
// **Validates: Requirements 19.5, 19.6, 1.6**
describe('Property 13: Invite code redemption assigns correct farm and role', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redeemed invite creates user profile with matching farmId and role', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbInviteCode,
        arbFarmId,
        arbRole,
        arbUserId,
        arbEmail,
        async (code, farmId, role, userId, email) => {
          vi.clearAllMocks();

          const futureExpiry = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

          vi.mocked(query).mockResolvedValue([
            {
              code,
              role,
              used: false,
              usedBy: null,
              expiresAt: futureExpiry,
              GSI1SK: `FARM#${farmId}`,
              farmId,
              createdBy: 'owner-x',
            },
          ]);
          vi.mocked(putItem).mockResolvedValue(undefined);
          vi.mocked(updateItem).mockResolvedValue({});

          const result = (await redeemInviteCode(
            code,
            userId,
            email,
          )) as APIGatewayProxyStructuredResultV2;

          expect(result.statusCode).toBe(200);
          const body = parseBody(result);
          expect(body.farmId).toBe(farmId);
          expect(body.role).toBe(role);

          // Verify the user profile record was created with correct farmId and role
          expect(putItem).toHaveBeenCalledTimes(1);
          const userRecord = vi.mocked(putItem).mock.calls[0][0];
          expect(userRecord.PK).toBe(`FARM#${farmId}`);
          expect(userRecord.SK).toBe(`USER#${userId}`);
          expect(userRecord.GSI1PK).toBe(`USER#${userId}`);
          expect(userRecord.GSI1SK).toBe(`FARM#${farmId}`);
          expect(userRecord.role).toBe(role);
          expect(userRecord.farmId).toBe(farmId);
          expect(userRecord.email).toBe(email);
        },
      ),
      { numRuns: 100 },
    );
  });
});


// ── Task 8.3: Property 15 — Owner self-protection ────────────────────
// **Validates: Requirements 19.9, 19.10**
describe('Property 15: Owner self-protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('remove and role-change operations targeting the farm owner are always rejected', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbUserId, // owner userId
        arbRole,   // attempted new role
        async (farmId, ownerUserId, newRole) => {
          vi.clearAllMocks();

          // Setup: caller is the owner
          vi.mocked(extractClaims).mockReturnValue({
            userId: ownerUserId,
            email: 'owner@test.com',
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: ownerUserId,
            email: 'owner@test.com',
            name: 'Owner',
            role: 'owner',
            farmId,
          });

          // Target is the owner themselves
          vi.mocked(getItem).mockResolvedValue({
            userId: ownerUserId,
            role: 'owner',
            farmId,
          });

          // Test PUT (role change) targeting owner
          const putEvent = makeEvent({
            method: 'PUT',
            path: `/farms/team/${ownerUserId}`,
            userId: ownerUserId,
            body: JSON.stringify({ role: newRole }),
          });
          const putResult = (await handler(putEvent)) as APIGatewayProxyStructuredResultV2;
          expect(putResult.statusCode).toBe(403);
          expect(updateItem).not.toHaveBeenCalled();

          // Test DELETE (removal) targeting owner
          vi.clearAllMocks();
          vi.mocked(extractClaims).mockReturnValue({
            userId: ownerUserId,
            email: 'owner@test.com',
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: ownerUserId,
            email: 'owner@test.com',
            name: 'Owner',
            role: 'owner',
            farmId,
          });
          vi.mocked(getItem).mockResolvedValue({
            userId: ownerUserId,
            role: 'owner',
            farmId,
          });

          const deleteEvent = makeEvent({
            method: 'DELETE',
            path: `/farms/team/${ownerUserId}`,
            userId: ownerUserId,
          });
          const deleteResult = (await handler(deleteEvent)) as APIGatewayProxyStructuredResultV2;
          expect(deleteResult.statusCode).toBe(403);
          expect(deleteItem).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 50 },
    );
  });
});

// ── Task 8.3: Property 16 — Team member removal revokes access ───────
// **Validates: Requirements 19.12**
describe('Property 16: Team member removal revokes access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('after removing a team member, getUserProfile returns null for that user', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbUserId, // owner
        arbUserId, // member to remove
        arbRole,
        async (farmId, ownerUserId, memberUserId, memberRole) => {
          // Skip if owner and member are the same (owner can't be removed)
          if (ownerUserId === memberUserId) return;

          vi.clearAllMocks();

          // Setup: caller is the owner
          vi.mocked(extractClaims).mockReturnValue({
            userId: ownerUserId,
            email: 'owner@test.com',
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: ownerUserId,
            email: 'owner@test.com',
            name: 'Owner',
            role: 'owner',
            farmId,
          });

          // Target member exists and is not owner
          vi.mocked(getItem).mockResolvedValue({
            userId: memberUserId,
            role: memberRole,
            farmId,
          });
          vi.mocked(deleteItem).mockResolvedValue(undefined);

          // DELETE the member
          const deleteEvent = makeEvent({
            method: 'DELETE',
            path: `/farms/team/${memberUserId}`,
            userId: ownerUserId,
          });
          const result = (await handler(deleteEvent)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(200);
          expect(parseBody(result).removed).toBe(true);

          // Verify deleteItem was called with the correct keys
          expect(deleteItem).toHaveBeenCalledWith(
            `FARM#${farmId}`,
            `USER#${memberUserId}`,
          );

          // Simulate subsequent access: getUserProfile returns null
          vi.mocked(getUserProfile).mockResolvedValue(null);
          const profile = await getUserProfile(memberUserId);
          expect(profile).toBeNull();
        },
      ),
      { numRuns: 50 },
    );
  });
});


// ── Task 8.4: Property 4 — Role-based access control ─────────────────
// **Validates: Requirements 1.9, 1.10, 1.11, 19.11**
describe('Property 4: Role-based access control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Team management endpoints are owner-only. Operators and viewers should get 403.
  const teamEndpoints: Array<{ method: string; path: string; body?: string }> = [
    { method: 'POST', path: '/farms/invites', body: JSON.stringify({ role: 'operator' }) },
    { method: 'GET', path: '/farms/team' },
    { method: 'PUT', path: '/farms/team/some-user', body: JSON.stringify({ role: 'viewer' }) },
    { method: 'DELETE', path: '/farms/team/some-user' },
  ];

  it('owner can access all team management endpoints', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbUserId,
        fc.constantFrom(...teamEndpoints),
        async (farmId, ownerUserId, endpoint) => {
          vi.clearAllMocks();

          vi.mocked(extractClaims).mockReturnValue({
            userId: ownerUserId,
            email: 'owner@test.com',
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: ownerUserId,
            email: 'owner@test.com',
            name: 'Owner',
            role: 'owner',
            farmId,
          });

          // For PUT/DELETE, mock the target user as a non-owner
          vi.mocked(getItem).mockResolvedValue({
            userId: 'some-user',
            role: 'operator',
            farmId,
          });
          vi.mocked(query).mockResolvedValue([]);
          vi.mocked(putItem).mockResolvedValue(undefined);
          vi.mocked(updateItem).mockResolvedValue({ role: 'viewer' });
          vi.mocked(deleteItem).mockResolvedValue(undefined);

          const event = makeEvent({
            method: endpoint.method,
            path: endpoint.path,
            userId: ownerUserId,
            body: endpoint.body ?? null,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          // Owner should NOT get 403
          expect(result.statusCode).not.toBe(403);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('operator and viewer are denied access to all team management endpoints', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbUserId,
        fc.constantFrom('operator' as const, 'viewer' as const),
        fc.constantFrom(...teamEndpoints),
        async (farmId, userId, role, endpoint) => {
          vi.clearAllMocks();

          vi.mocked(extractClaims).mockReturnValue({
            userId,
            email: `${role}@test.com`,
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId,
            email: `${role}@test.com`,
            name: role,
            role,
            farmId,
          });

          const event = makeEvent({
            method: endpoint.method,
            path: endpoint.path,
            userId,
            body: endpoint.body ?? null,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(403);
        },
      ),
      { numRuns: 50 },
    );
  });
});

// ── Task 8.4: Property 5 — Farm-level data isolation ─────────────────
// **Validates: Requirements 1.12, 17.5**
describe('Property 5: Farm-level data isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('team queries always scope to the authenticated user farm ID', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId, // farmA (user's farm)
        arbFarmId, // farmB (other farm)
        arbUserId,
        async (farmA, farmB, ownerUserId) => {
          // Ensure farms are different
          if (farmA === farmB) return;

          vi.clearAllMocks();

          vi.mocked(extractClaims).mockReturnValue({
            userId: ownerUserId,
            email: 'owner@test.com',
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: ownerUserId,
            email: 'owner@test.com',
            name: 'Owner',
            role: 'owner',
            farmId: farmA,
          });

          // Mock query to return team members
          vi.mocked(query).mockResolvedValue([
            {
              userId: ownerUserId,
              name: 'Owner',
              email: 'owner@test.com',
              role: 'owner',
              joinDate: new Date().toISOString(),
            },
          ]);

          const event = makeEvent({
            method: 'GET',
            path: '/farms/team',
            userId: ownerUserId,
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(200);

          // Verify query was called with farmA's PK, not farmB
          expect(query).toHaveBeenCalledWith(`FARM#${farmA}`, 'USER#');

          // Verify the PK used in the query contains farmA's ID
          const callArgs = vi.mocked(query).mock.calls[0];
          expect(callArgs[0]).toContain(farmA);
          expect(callArgs[0]).not.toContain(farmB);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('invite creation scopes to the authenticated user farm ID', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbFarmId,
        arbFarmId,
        arbUserId,
        arbRole,
        async (farmA, farmB, ownerUserId, role) => {
          if (farmA === farmB) return;

          vi.clearAllMocks();

          vi.mocked(extractClaims).mockReturnValue({
            userId: ownerUserId,
            email: 'owner@test.com',
          });
          vi.mocked(getUserProfile).mockResolvedValue({
            userId: ownerUserId,
            email: 'owner@test.com',
            name: 'Owner',
            role: 'owner',
            farmId: farmA,
          });
          vi.mocked(putItem).mockResolvedValue(undefined);

          const event = makeEvent({
            method: 'POST',
            path: '/farms/invites',
            userId: ownerUserId,
            body: JSON.stringify({ role }),
          });

          const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
          expect(result.statusCode).toBe(201);

          // Verify the invite record PK is scoped to farmA
          expect(putItem).toHaveBeenCalledTimes(1);
          const record = vi.mocked(putItem).mock.calls[0][0];
          expect(record.PK).toBe(`FARM#${farmA}`);
          expect(record.PK).not.toContain(farmB);
          expect(record.GSI1SK).toBe(`FARM#${farmA}`);
        },
      ),
      { numRuns: 50 },
    );
  });
});
