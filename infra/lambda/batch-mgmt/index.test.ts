import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// Mock the db module
vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
  updateItem: vi.fn(),
}));

// Mock the auth module
vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem, query, updateItem } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

function makeEvent(overrides: {
  method?: string;
  path?: string;
  userId?: string;
  email?: string;
  body?: string | null;
  queryStringParameters?: Record<string, string>;
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', userId = 'user-123', email = 'test@example.com', body = null, queryStringParameters } = overrides;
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
    queryStringParameters: queryStringParameters ?? undefined,
  } as unknown as APIGatewayProxyEventV2;
}

const validBatchBody = {
  flockType: 'broiler',
  name: 'Batch 1',
  birdsStocked: 500,
  startDate: '2024-01-15',
  initialInvestment: 1000,
  chickCost: 250,
  targetMarketWeight: 2.5,
  expectedLayingAge: null,
};

describe('batchMgmt handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-123', email: 'test@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-123',
      email: 'test@example.com',
      name: 'Test User',
      role: 'owner',
      farmId: 'farm-abc',
    });
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing JWT claims'); });

      const event = makeEvent({ method: 'GET', path: '/batches' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);

      const event = makeEvent({ method: 'GET', path: '/batches' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('POST /batches', () => {
    it('creates a batch and returns 201', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches',
        body: JSON.stringify(validBatchBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.batchId).toBeDefined();
      expect(body.farmId).toBe('farm-abc');
      expect(body.flockType).toBe('broiler');
      expect(body.name).toBe('Batch 1');
      expect(body.birdsStocked).toBe(500);
      expect(body.status).toBe('active');
      expect(body.createdBy).toBe('user-123');
      expect(body.createdAt).toBeDefined();

      // Verify putItem was called with correct DynamoDB keys
      expect(putItem).toHaveBeenCalledTimes(1);
      const record = vi.mocked(putItem).mock.calls[0][0];
      expect(record.PK).toBe('FARM#farm-abc');
      expect((record.SK as string)).toMatch(/^BATCH#/);
      expect(record.status).toBe('active');
      expect(record.createdBy).toBe('user-123');
    });

    it('calculates bird age when start date is in the past', async () => {
      const pastDate = '2020-01-01';
      const event = makeEvent({
        method: 'POST',
        path: '/batches',
        body: JSON.stringify({ ...validBatchBody, startDate: pastDate }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(201);

      const body = JSON.parse(result.body as string);
      expect(body.birdAge).toBeDefined();
      expect(body.birdAge).toBeGreaterThan(0);
    });

    it('returns 400 for invalid JSON body', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches',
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
        path: '/batches',
        body: JSON.stringify({ flockType: 'broiler' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for invalid flockType', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches',
        body: JSON.stringify({ ...validBatchBody, flockType: 'turkey' }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 400 for negative birdsStocked', async () => {
      const event = makeEvent({
        method: 'POST',
        path: '/batches',
        body: JSON.stringify({ ...validBatchBody, birdsStocked: -10 }),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('rejects layer batch creation (layers are managed as Houses)', async () => {
      const layerBody = {
        ...validBatchBody,
        flockType: 'layer',
        targetMarketWeight: null,
        expectedLayingAge: 120,
      };
      const event = makeEvent({
        method: 'POST',
        path: '/batches',
        body: JSON.stringify(layerBody),
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('VALIDATION_ERROR');
      expect(body.message).toMatch(/Houses/);
    });
  });

  describe('GET /batches', () => {
    it('returns batches grouped by status', async () => {
      vi.mocked(query).mockResolvedValue([
        { batchId: 'b1', farmId: 'farm-abc', flockType: 'broiler', name: 'Active Batch', birdsStocked: 100, startDate: '2024-01-01', initialInvestment: 500, chickCost: 100, status: 'active', createdAt: '2024-01-01T00:00:00Z', createdBy: 'user-123' },
        { batchId: 'b2', farmId: 'farm-abc', flockType: 'layer', name: 'Archived Batch', birdsStocked: 200, startDate: '2023-06-01', initialInvestment: 800, chickCost: 200, status: 'archived', createdAt: '2023-06-01T00:00:00Z', createdBy: 'user-123' },
      ]);

      const event = makeEvent({ method: 'GET', path: '/batches' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.active).toHaveLength(1);
      expect(body.archived).toHaveLength(1);
      expect(body.active[0].name).toBe('Active Batch');
      expect(body.archived[0].name).toBe('Archived Batch');

      expect(query).toHaveBeenCalledWith('FARM#farm-abc', 'BATCH#');
    });

    it('returns empty arrays when no batches exist', async () => {
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({ method: 'GET', path: '/batches' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.active).toEqual([]);
      expect(body.archived).toEqual([]);
    });
  });

  describe('PUT /batches/{id}', () => {
    it('archives an active batch', async () => {
      vi.mocked(getItem).mockResolvedValue({
        batchId: 'b1', farmId: 'farm-abc', status: 'active',
      });
      vi.mocked(updateItem).mockResolvedValue({
        batchId: 'b1', farmId: 'farm-abc', status: 'archived',
      });

      const event = makeEvent({ method: 'PUT', path: '/batches/b1' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.status).toBe('archived');

      expect(updateItem).toHaveBeenCalledWith('FARM#farm-abc', 'BATCH#b1', { status: 'archived' });
    });

    it('returns 404 when batch does not exist', async () => {
      vi.mocked(getItem).mockResolvedValue(null);

      const event = makeEvent({ method: 'PUT', path: '/batches/nonexistent' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('BATCH_NOT_FOUND');
    });

    it('returns 400 when batch is already archived', async () => {
      vi.mocked(getItem).mockResolvedValue({
        batchId: 'b1', farmId: 'farm-abc', status: 'archived',
      });

      const event = makeEvent({ method: 'PUT', path: '/batches/b1' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('ALREADY_ARCHIVED');
    });
  });

  describe('GET /batches/{id}/compare', () => {
    it('returns comparison metrics for multiple batches', async () => {
      vi.mocked(getItem).mockImplementation(async (_pk, sk) => {
        if (sk === 'BATCH#b1') return { batchId: 'b1', farmId: 'farm-abc', name: 'Batch 1', flockType: 'broiler', startDate: '2024-01-01', status: 'active', birdsStocked: 100 };
        if (sk === 'BATCH#b2') return { batchId: 'b2', farmId: 'farm-abc', name: 'Batch 2', flockType: 'broiler', startDate: '2024-03-01', status: 'archived', birdsStocked: 200 };
        return null;
      });
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({
        method: 'GET',
        path: '/batches/b1/compare',
        queryStringParameters: { batchIds: 'b1,b2' },
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.comparisons).toHaveLength(2);
      expect(body.comparisons[0].name).toBe('Batch 1');
      expect(body.comparisons[1].name).toBe('Batch 2');
      expect(body.comparisons[0].metrics).toBeDefined();
    });

    it('returns 400 when batchIds param is missing', async () => {
      const event = makeEvent({
        method: 'GET',
        path: '/batches/b1/compare',
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('MISSING_PARAM');
    });

    it('returns 400 when fewer than 2 batch IDs provided', async () => {
      const event = makeEvent({
        method: 'GET',
        path: '/batches/b1/compare',
        queryStringParameters: { batchIds: 'b1' },
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_PARAM');
    });

    it('handles not-found batches in comparison', async () => {
      vi.mocked(getItem).mockResolvedValue(null);
      vi.mocked(query).mockResolvedValue([]);

      const event = makeEvent({
        method: 'GET',
        path: '/batches/b1/compare',
        queryStringParameters: { batchIds: 'b1,b2' },
      });

      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body as string);
      expect(body.comparisons[0].error).toBe('Batch not found');
    });
  });

  describe('unsupported routes', () => {
    it('returns 400 for unknown routes', async () => {
      const event = makeEvent({ method: 'DELETE', path: '/batches' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });
});
