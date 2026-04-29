import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (f: string) => `FARM#${f}`,
  housePK: (f: string, h: string) => `FARM#${f}#HOUSE#${h}`,
  houseGSI3PK: (h: string) => `HOUSE#${h}`,
  SK: { house: (h: string) => `HOUSE#${h}`, eggSale: (d: string, r: string) => `EGGSALE#${d}#${r}` },
  GSI2SK_H: { eggSale: (d: string, r: string) => `HEGGSALE#${d}#${r}` },
  putItem: vi.fn(),
  getItem: vi.fn(),
  query: vi.fn(),
}));
vi.mock('../shared/auth', () => ({ extractClaims: vi.fn(), getUserProfile: vi.fn() }));

import { handler } from './index';
import { putItem, getItem, query } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

const ev = (method: string, path: string, body?: unknown): APIGatewayProxyEventV2 => ({
  requestContext: { http: { method, path: '' }, authorizer: { jwt: { claims: { sub: 'u1', email: 'e' } } } },
  rawPath: path, body: body ? JSON.stringify(body) : null,
  headers: {}, isBase64Encoded: false, routeKey: '', version: '2.0', rawQueryString: '',
} as unknown as APIGatewayProxyEventV2);

describe('houseEggSales handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'u1', email: 'e' });
    vi.mocked(getUserProfile).mockResolvedValue({ userId: 'u1', email: 'e', name: 'T', role: 'owner', farmId: 'f1' });
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
  });

  it('creates egg sale with computed totalRevenue', async () => {
    const res = (await handler(ev('POST', '/houses/h1/egg-sales', {
      date: '2024-06-01', buyerName: 'Buyer', cratesSold: 10, pricePerCrate: 3.5, paymentMethod: 'cash',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body as string);
    expect(body.totalRevenue).toBe(35);
    expect(putItem).toHaveBeenCalled();
  });

  it('returns 404 when house missing', async () => {
    vi.mocked(getItem).mockResolvedValue(null);
    const res = (await handler(ev('POST', '/houses/missing/egg-sales', {
      date: '2024-06-01', buyerName: 'B', cratesSold: 1, pricePerCrate: 3, paymentMethod: 'cash',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(404);
  });

  it('lists egg sales', async () => {
    vi.mocked(query).mockResolvedValue([{ recordId: 'r1', houseId: 'h1', cratesSold: 5, totalRevenue: 15 }]);
    const res = (await handler(ev('GET', '/houses/h1/egg-sales'))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body as string).sales).toHaveLength(1);
  });

  it('viewer forbidden from POST', async () => {
    vi.mocked(getUserProfile).mockResolvedValue({ userId: 'u1', email: 'e', name: 'T', role: 'viewer', farmId: 'f1' });
    const res = (await handler(ev('POST', '/houses/h1/egg-sales', {
      date: '2024-06-01', buyerName: 'B', cratesSold: 1, pricePerCrate: 3, paymentMethod: 'cash',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(403);
  });
});
