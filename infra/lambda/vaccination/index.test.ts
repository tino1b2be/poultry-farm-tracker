import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
    vaccination: (date: string, recordId: string) => `VAC#${date}#${recordId}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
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
import { putItem, getItem, query } from '../shared/db';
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

const validVaccinationBody = {
  date: '2024-03-15',
  vaccineName: 'Newcastle Disease',
  method: 'oral' as const,
  dosage: '1ml per bird',
  notes: 'First round',
};

const mockBatch = {
  PK: 'FARM#farm-abc',
  SK: 'BATCH#batch-1',
  batchId: 'batch-1',
  farmId: 'farm-abc',
  flockType: 'broiler',
  name: 'Batch 1',
  birdsStocked: 500,
  startDate: '2024-03-01',
  status: 'active',
};

describe('vaccination handler', () => {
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
    vi.mocked(getItem).mockResolvedValue(mockBatch);
    vi.mocked(query).mockResolvedValue([]);
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/vaccinations' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/vaccinations' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/vaccinations', () => {
    it('creates a vaccination record and returns 201 with birdAge', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify(validVaccinationBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-03-15');
      expect(body.vaccineName).toBe('Newcastle Disease');
      expect(body.method).toBe('oral');
      expect(body.dosage).toBe('1ml per bird');
      expect(body.birdAge).toBe(15); // March 1 to March 15 = 15 days (inclusive of day 1)
      expect(body.notes).toBe('First round');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('VAC#2024-03-15#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('VAC#2024-03-15#test-uuid-1234');
    });

    it('creates a vaccination with null optional notes', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify({
          date: '2024-03-15',
          vaccineName: 'Gumboro',
          method: 'injection',
          dosage: '0.5ml',
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.vaccineName).toBe('Gumboro');
      expect(body.method).toBe('injection');
      expect(body.notes).toBeNull();
    });

    it('returns 404 when batch does not exist', async () => {
      vi.mocked(getItem).mockResolvedValue(null);
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-999/vaccinations',
        body: JSON.stringify(validVaccinationBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('BATCH_NOT_FOUND');
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 when vaccineName is empty', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify({ ...validVaccinationBody, vaccineName: '' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when vaccineName is missing', async () => {
      const { vaccineName, ...noName } = validVaccinationBody;
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify(noName),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify({ ...validVaccinationBody, date: '15-03-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for invalid method value', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify({ ...validVaccinationBody, method: 'topical' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/vaccinations',
        body: JSON.stringify({ date: '2024-03-15' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('accepts all valid method values', async () => {
      const methods = ['oral', 'injection', 'spray', 'eye_drop'];
      for (const m of methods) {
        vi.clearAllMocks();
        vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
        vi.mocked(getUserProfile).mockResolvedValue({
          userId: 'user-123',
          email: 'test@example.com',
          name: 'Test User',
          role: 'operator',
          farmId: 'farm-abc',
        });
        vi.mocked(getItem).mockResolvedValue(mockBatch);

        const event = makeEvent({
          method: 'POST',
          path: '/batches/batch-1/vaccinations',
          body: JSON.stringify({ ...validVaccinationBody, method: m }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);
      }
    });
  });

  describe('GET /batches/{batchId}/vaccinations', () => {
    it('returns vaccinations sorted by date descending', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-03-05', vaccineName: 'Newcastle', method: 'oral', dosage: '1ml', birdAge: 5, notes: null, createdBy: 'user-123', createdAt: '2024-03-05T10:00:00Z' },
        { recordId: 'r3', batchId: 'batch-1', date: '2024-03-20', vaccineName: 'Gumboro', method: 'injection', dosage: '0.5ml', birdAge: 20, notes: 'Booster', createdBy: 'user-123', createdAt: '2024-03-20T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-03-12', vaccineName: 'Infectious Bronchitis', method: 'spray', dosage: '1ml', birdAge: 12, notes: null, createdBy: 'user-123', createdAt: '2024-03-12T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/vaccinations' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.vaccinations).toHaveLength(3);
      // Verify descending date order
      expect(body.vaccinations[0].date).toBe('2024-03-20');
      expect(body.vaccinations[1].date).toBe('2024-03-12');
      expect(body.vaccinations[2].date).toBe('2024-03-05');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'VAC#');
    });

    it('returns empty array when no vaccinations exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/vaccinations' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.vaccinations).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/vaccinations' });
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
