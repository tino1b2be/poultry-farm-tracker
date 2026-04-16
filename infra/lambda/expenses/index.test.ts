import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    expense: (date: string, recordId: string) => `EXPENSE#${date}#${recordId}`,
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

const validExpenseBody = {
  date: '2024-03-10',
  category: 'labor' as const,
  description: 'Farm hand wages',
  amount: 50,
  notes: 'Weekly payment',
};

describe('expenses handler', () => {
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
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/expenses' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'POST', path: '/batches/batch-1/expenses' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches/{batchId}/expenses', () => {
    it('creates an expense and returns 201', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify(validExpenseBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.recordId).toBe('test-uuid-1234');
      expect(body.batchId).toBe('batch-1');
      expect(body.date).toBe('2024-03-10');
      expect(body.category).toBe('labor');
      expect(body.description).toBe('Farm hand wages');
      expect(body.amount).toBe(50);
      expect(body.notes).toBe('Weekly payment');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc#BATCH#batch-1');
      expect(record.SK).toBe('EXPENSE#2024-03-10#test-uuid-1234');
      expect(record.GSI2PK).toBe('FARM#farm-abc');
      expect(record.GSI2SK).toBe('EXPENSE#2024-03-10#test-uuid-1234');
    });

    it('creates an expense with null optional fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({
          date: '2024-03-10',
          category: 'utilities',
          amount: 25,
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.category).toBe('utilities');
      expect(body.amount).toBe(25);
      expect(body.description).toBeNull();
      expect(body.notes).toBeNull();
    });

    it('creates an expense with category "other" and valid description', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({
          date: '2024-03-10',
          category: 'other',
          description: 'Miscellaneous farm supplies',
          amount: 15,
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.category).toBe('other');
      expect(body.description).toBe('Miscellaneous farm supplies');
    });

    it('returns 400 when category is "other" and description is missing', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({
          date: '2024-03-10',
          category: 'other',
          amount: 15,
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when category is "other" and description is empty string', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({
          date: '2024-03-10',
          category: 'other',
          description: '',
          amount: 15,
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when category is "other" and description is whitespace only', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({
          date: '2024-03-10',
          category: 'other',
          description: '   ',
          amount: 15,
        }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: 'not json',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_JSON');
    });

    it('returns 400 for zero amount', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({ ...validExpenseBody, amount: 0 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for negative amount', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({ ...validExpenseBody, amount: -10 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for missing required fields', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({ date: '2024-03-10' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid date format', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({ ...validExpenseBody, date: '10-03-2024' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for invalid category', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches/batch-1/expenses',
        body: JSON.stringify({ ...validExpenseBody, category: 'food' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('accepts all valid categories', async () => {
      const categories = ['labor', 'medication', 'utilities', 'transport', 'equipment'];
      for (const category of categories) {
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
          path: '/batches/batch-1/expenses',
          body: JSON.stringify({ ...validExpenseBody, category }),
        });

        const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
        expect(result.statusCode).toBe(201);
      }
    });
  });

  describe('GET /batches/{batchId}/expenses', () => {
    it('returns all expenses for a batch', async () => {
      vi.mocked(query).mockResolvedValue([
        { recordId: 'r1', batchId: 'batch-1', date: '2024-03-05', category: 'labor', description: 'Wages', amount: 50, notes: null, createdBy: 'user-123', createdAt: '2024-03-05T10:00:00Z' },
        { recordId: 'r2', batchId: 'batch-1', date: '2024-03-10', category: 'medication', description: 'Antibiotics', amount: 30, notes: 'For sick birds', createdBy: 'user-123', createdAt: '2024-03-10T10:00:00Z' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/expenses' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.expenses).toHaveLength(2);
      expect(body.expenses[0].recordId).toBe('r1');
      expect(body.expenses[0].category).toBe('labor');
      expect(body.expenses[0].amount).toBe(50);
      expect(body.expenses[1].recordId).toBe('r2');
      expect(body.expenses[1].notes).toBe('For sick birds');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc#BATCH#batch-1', 'EXPENSE#');
    });

    it('returns empty array when no expenses exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches/batch-1/expenses' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.expenses).toEqual([]);
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown methods', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches/batch-1/expenses' });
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
