import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  housePK: (farmId: string, houseId: string) => `FARM#${farmId}#HOUSE#${houseId}`,
  houseGSI3PK: (houseId: string) => `HOUSE#${houseId}`,
  SK: {
    house: (houseId: string) => `HOUSE#${houseId}`,
    daily: (date: string) => `DAILY#${date}`,
  },
  GSI2SK_H: {
    daily: (date: string) => `HDAILY#${date}`,
  },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { putItem, getItem, query } from '../shared/db';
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

describe('houseDailyEntry handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-1', email: 'u@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1', email: 'u@example.com', name: 'T', role: 'owner', farmId: 'farm-1',
    });
  });

  it('creates an entry and computes liveBirdCount + egg production rate', async () => {
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
    // Additions: 100 birds. No mortality/sales. liveBirdCount = 100, rate = 80/100*100 = 80%
    vi.mocked(query).mockImplementation(async (_pk, prefix) => {
      if (prefix === 'BIRDADD#') return [{ date: '2024-05-01', quantity: 100 }];
      return [];
    });
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/daily',
      body: JSON.stringify({ date: '2024-06-01', eggsCollected: 80 }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body as string);
    expect(body.eggsCollected).toBe(80);
    expect(body.liveBirdCountAtDate).toBe(100);
    expect(body.eggProductionRate).toBe(80);
    expect(putItem).toHaveBeenCalledOnce();
  });

  it('returns 404 when house does not exist', async () => {
    vi.mocked(getItem).mockResolvedValue(null);
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/missing/daily',
      body: JSON.stringify({ date: '2024-06-01', eggsCollected: 80 }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(404);
  });

  it('validates required eggsCollected field', async () => {
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/daily',
      body: JSON.stringify({ date: '2024-06-01' }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(400);
  });

  it('returns null egg production rate when no birds alive', async () => {
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
    vi.mocked(query).mockResolvedValue([]); // no additions → 0 live birds
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/daily',
      body: JSON.stringify({ date: '2024-06-01', eggsCollected: 0 }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body as string);
    expect(body.liveBirdCountAtDate).toBe(0);
    expect(body.eggProductionRate).toBeNull();
  });

  it('lists daily entries sorted ascending by date', async () => {
    vi.mocked(query).mockResolvedValue([
      { date: '2024-06-02', eggsCollected: 85 },
      { date: '2024-06-01', eggsCollected: 80 },
    ]);
    const res = (await handler(makeEvent({ method: 'GET', path: '/houses/h1/daily' }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body as string);
    expect(body.entries[0].date).toBe('2024-06-01');
  });

  it('gets single entry by date with live bird count', async () => {
    vi.mocked(getItem).mockImplementation(async (_pk, sk) => {
      if (sk === 'DAILY#2024-06-01') {
        return { houseId: 'h1', date: '2024-06-01', eggsCollected: 80 };
      }
      return null;
    });
    vi.mocked(query).mockImplementation(async (_pk, prefix) => {
      if (prefix === 'BIRDADD#') return [{ date: '2024-05-01', quantity: 100 }];
      return [];
    });
    const res = (await handler(makeEvent({
      method: 'GET', path: '/houses/h1/daily/2024-06-01',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body as string);
    expect(body.liveBirdCountAtDate).toBe(100);
  });

  it('returns 404 when specific entry missing', async () => {
    vi.mocked(getItem).mockResolvedValue(null);
    const res = (await handler(makeEvent({
      method: 'GET', path: '/houses/h1/daily/2024-06-01',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(404);
  });

  it('viewer cannot post', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1', email: 'u@example.com', name: 'T', role: 'viewer', farmId: 'farm-1',
    });
    const res = (await handler(makeEvent({
      method: 'POST', path: '/houses/h1/daily',
      body: JSON.stringify({ date: '2024-06-01', eggsCollected: 80 }),
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(403);
  });
});
