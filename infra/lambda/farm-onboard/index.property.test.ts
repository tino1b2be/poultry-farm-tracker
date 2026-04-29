import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fc from 'fast-check';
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
import { putItem } from '../shared/db';

// ── Generators ───────────────────────────────────────────────────────

// Cognito-style user IDs (sub claim): UUID-like alphanumeric + hyphens
const arbUserId = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789-'.split('')), {
    minLength: 1,
    maxLength: 36,
  })
  .filter((s) => s.trim().length > 0);

// Email addresses
const arbEmail = fc
  .tuple(
    fc.stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')), {
      minLength: 1,
      maxLength: 20,
    }),
    fc.constantFrom('example.com', 'test.org', 'mail.co'),
  )
  .map(([local, domain]) => `${local}@${domain}`);

// Non-empty farm name
const arbFarmName = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')), {
    minLength: 1,
    maxLength: 50,
  })
  .filter((s) => s.trim().length > 0);

function makeEvent(overrides: {
  method: string;
  path: string;
  userId: string;
  email: string;
  body: string | null;
}): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: overrides.method, path: '' },
      authorizer: {
        jwt: { claims: { sub: overrides.userId, email: overrides.email } },
      },
    },
    rawPath: overrides.path,
    body: overrides.body,
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

// **Validates: Requirements 19.13, 1.14**
describe('Property 21: Data provenance tracking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Farm record ownerId matches the authenticated userId from JWT claims', async () => {
    await fc.assert(
      fc.asyncProperty(arbUserId, arbEmail, arbFarmName, async (userId, email, farmName) => {
        vi.mocked(putItem).mockReset();

        const event = makeEvent({
          method: 'POST',
          path: '/farms',
          userId,
          email,
          body: JSON.stringify({
            name: farmName,
            location: 'Test Location',
            contact: '+263771234567',
          }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);

        // First putItem call is the Farm record
        const farmRecord = vi.mocked(putItem).mock.calls[0][0];
        expect(farmRecord.ownerId).toBe(userId);
      }),
      { numRuns: 100 },
    );
  });

  it('User Profile record userId matches the authenticated userId from JWT claims', async () => {
    await fc.assert(
      fc.asyncProperty(arbUserId, arbEmail, arbFarmName, async (userId, email, farmName) => {
        vi.mocked(putItem).mockReset();

        const event = makeEvent({
          method: 'POST',
          path: '/farms',
          userId,
          email,
          body: JSON.stringify({
            name: farmName,
            location: 'Test Location',
            contact: '+263771234567',
          }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);

        // Second putItem call is the User Profile record
        const userRecord = vi.mocked(putItem).mock.calls[1][0];
        expect(userRecord.userId).toBe(userId);
        expect(userRecord.SK).toBe(`USER#${userId}`);
        expect(userRecord.GSI1PK).toBe(`USER#${userId}`);
      }),
      { numRuns: 100 },
    );
  });

  it('Both Farm and User Profile records consistently reference the same userId', async () => {
    await fc.assert(
      fc.asyncProperty(arbUserId, arbEmail, arbFarmName, async (userId, email, farmName) => {
        vi.mocked(putItem).mockReset();

        const event = makeEvent({
          method: 'POST',
          path: '/farms',
          userId,
          email,
          body: JSON.stringify({
            name: farmName,
            location: 'Test Location',
            contact: '+263771234567',
          }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);

        expect(putItem).toHaveBeenCalledTimes(3);

        const farmRecord = vi.mocked(putItem).mock.calls[0][0];
        const userRecord = vi.mocked(putItem).mock.calls[1][0];

        // Farm's ownerId and User Profile's userId must both match the JWT userId
        expect(farmRecord.ownerId).toBe(userId);
        expect(userRecord.userId).toBe(userId);
        // The user profile must reference the same farm
        expect(userRecord.farmId).toBe(farmRecord.farmId);
      }),
      { numRuns: 100 },
    );
  });
});
