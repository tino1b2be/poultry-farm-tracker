import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    mortality: (date: string, recordId: string) => `MORT#${date}#${recordId}`,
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

const validMortalityBody = {
  date: '2024-03-15',
  numberDead: 3,
  suspectedCause: 'disease' as const,
  actionTaken: 'Isolated affected birds',
  notes: 'Found dead in morning',
};

describe('mortality handler', () => {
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
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/mortality' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/mortality' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/mortality', () => {
    it('creates a mortality record and returns 201', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify(validMortalityBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-03-15');
      expect(body.numberDead).toBe(3);
      expect(body.suspectedCause).toBe('disease');
      expect(body.actionTaken).toBe('Isolated affected birds');
      expect(body.notes).toBe('Found dead in morning');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('MORT#2024-03-15#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('MORT#2024-03-15#test-uuid-1234');
    });

    it('creates a mortality record with null optional fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({
          date: '2024-03-15',
          numberDead: 1,
          suspectedCause: 'unknown',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.numberDead).toBe(1);
      expect(body.suspectedCause).toBe('unknown');
      expect(body.actionTaken).toBeNull();
      expect(body.notes).toBeNull();
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 when numberDead is zero', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({ ...validMortalityBody, numberDead: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when numberDead is negative', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({ ...validMortalityBody, numberDead: -5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when numberDead is not an integer', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({ ...validMortalityBody, numberDead: 2.5 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({ ...validMortalityBody, date: '15-03-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for invalid suspectedCause value', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({ ...validMortalityBody, suspectedCause: 'drowning' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/mortality',
        body: JSON.stringify({ date: '2024-03-15' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('accepts all valid suspectedCause values', async () => {
      const causes = ['disease', 'heat_stress', 'cold_stress', 'predator', 'trampling', 'unknown', 'other'];
      for (const cause of causes) {
        vi.clearAllMocks();
        vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
        vi.mocked(getUserProfile).mockResolvedValue({
          userId: 'user-123',
          email: 'test@example.com',
          name: 'Test User',
          role: 'operator',
          farmId: 'farm-abc',
        });

        const event = makeEvent({
          method: 'POST',
          path: '/batches/batch-1/mortality',
          body: JSON.stringify({ ...validMortalityBody, suspectedCause: cause }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);
      }
    });
  });

  describe('GET /batches/{batchId}/mortality', () => {
    it('returns mortality records for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-03-05', numberDead: 2, suspectedCause: 'disease', actionTaken: 'Medicated', notes: null, createdBy: 'user-123', createdAt: '2024-03-05T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-03-12', numberDead: 1, suspectedCause: 'unknown', actionTaken: null, notes: 'Found in corner', createdBy: 'user-123', createdAt: '2024-03-12T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/mortality' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.mortalityRecords).toHaveLength(2);
      expect(body.mortalityRecords[0].recordId).toBe('r1');
      expect(body.mortalityRecords[0].numberDead).toBe(2);
      expect(body.mortalityRecords[1].recordId).toBe('r2');
      expect(body.mortalityRecords[1].actionTaken).toBeNull();

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'MORT#');
    });

    it('returns empty array when no mortality records exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/mortality' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.mortalityRecords).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/mortality' });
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
