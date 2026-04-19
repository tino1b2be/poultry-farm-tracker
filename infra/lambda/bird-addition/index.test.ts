import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  housePK: (farmId: string, houseId: string) => `FARM#${farmId}#HOUSE#${houseId}`,
  houseGSI3PK: (houseId: string) => `HOUSE#${houseId}`,
  SK: {
    house: (houseId: string) => `HOUSE#${houseId}`,
    birdAddition: (date: string, recordId: string) => `BIRDADD#${date}#${recordId}`,
  },
  GSI2SK_H: {
    birdAddition: (date: string, recordId: string) => `BIRDADD#${date}#${recordId}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
  deleteItem: vi.fn(),
}));

vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem, query, deleteItem } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

function makeEvent(o: { method?: string; path?: string; body?: string | null }): APIGatewayProxyEventV2 {
  return {
    requestContext: {
      http: { method: o.method ?? 'GET', path: '' },
      authorizer: { jwt: { claims: { sub: 'user-1', email: 'u@example.com' } } },
    },
    rawPath: o.path ?? '/',
    body: o.body ?? null,
    headers: {}, isBase64Encoded: false, routeKey: '', version: '2.0', rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

describe('birdAddition handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-1', email: 'u@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1', email: 'u@example.com', name: 'T', role: 'owner', farmId: 'farm-1',
    });
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' }); // house exists
  });

  it('creates a bird addition and returns 201', async () => {
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/bird-additions',
      body: JSON.stringify({
        date: '2024-06-01', quantity: 50, costPerBird: 8, totalCost: 400,
        supplier: 'Hatchery A', ageAtPlacementWeeks: 18, notes: null,
      }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body as string);
    expect(body.quantity).toBe(50);
    expect(body.totalCost).toBe(400);
    expect(putItem).toHaveBeenCalledOnce();
    const rec = vi.mocked(putItem).mock.calls[0][0];
    expect(rec.PK).toBe('FARM#farm-1#HOUSE#h1');
    expect(rec.GSI3PK).toBe('HOUSE#h1');
  });

  it('rejects when totalCost does not match quantity × costPerBird', async () => {
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/bird-additions',
      body: JSON.stringify({
        date: '2024-06-01', quantity: 50, costPerBird: 8, totalCost: 999,
        ageAtPlacementWeeks: 18,
      }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when house does not exist', async () => {
    vi.mocked(getItem).mockResolvedValue(null);
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/missing/bird-additions',
      body: JSON.stringify({
        date: '2024-06-01', quantity: 50, costPerBird: 8, totalCost: 400,
        ageAtPlacementWeeks: 18,
      }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(404);
  });

  it('viewer cannot create', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1', email: 'u@example.com', name: 'T', role: 'viewer', farmId: 'farm-1',
    });
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/bird-additions',
      body: JSON.stringify({
        date: '2024-06-01', quantity: 50, costPerBird: 8, totalCost: 400,
        ageAtPlacementWeeks: 18,
      }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(403);
  });

  it('lists additions sorted by date desc', async () => {
    vi.mocked(query).mockResolvedValue([
      { SK: 'BIRDADD#2024-01-01#a', recordId: 'a', date: '2024-01-01', quantity: 10, ageAtPlacementWeeks: 18 },
      { SK: 'BIRDADD#2024-06-01#b', recordId: 'b', date: '2024-06-01', quantity: 20, ageAtPlacementWeeks: 18 },
    ]);
    const res = (await handler(makeEvent({ method: 'GET', path: '/houses/h1/bird-additions' }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body as string);
    expect(body.additions[0].date).toBe('2024-06-01');
    expect(body.additions[1].date).toBe('2024-01-01');
  });

  it('delete within 24h succeeds', async () => {
    const now = new Date().toISOString();
    vi.mocked(query).mockResolvedValue([
      { PK: 'FARM#farm-1#HOUSE#h1', SK: 'BIRDADD#2024-06-01#a', recordId: 'a', createdAt: now },
    ]);
    const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1/bird-additions/a' }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    expect(deleteItem).toHaveBeenCalled();
  });

  it('delete after 24h rejected', async () => {
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    vi.mocked(query).mockResolvedValue([
      { PK: 'FARM#farm-1#HOUSE#h1', SK: 'BIRDADD#2024-01-01#a', recordId: 'a', createdAt: old },
    ]);
    const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1/bird-additions/a' }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body as string);
    expect(body.error).toBe('DELETE_WINDOW_EXPIRED');
  });

  it('non-owner cannot delete', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1', email: 'u@example.com', name: 'T', role: 'operator', farmId: 'farm-1',
    });
    const res = (await handler(makeEvent({ method: 'DELETE', path: '/houses/h1/bird-additions/a' }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(403);
  });
});
