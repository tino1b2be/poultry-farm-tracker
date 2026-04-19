import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (f: string) => `FARM#${f}`,
  housePK: (f: string, h: string) => `FARM#${f}#HOUSE#${h}`,
  houseGSI3PK: (h: string) => `HOUSE#${h}`,
  SK: { house: (h: string) => `HOUSE#${h}`, mortality: (d: string, r: string) => `MORT#${d}#${r}` },
  GSI2SK_H: { mortality: (d: string, r: string) => `HMORT#${d}#${r}` },
  putItem: vi.fn(), getItem: vi.fn(), query: vi.fn(),
}));
vi.mock('../shared/auth', () => ({ extractClaims: vi.fn(), getUserProfile: vi.fn() }));

import { handler } from './index';
import { getItem, query } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

const ev = (method: string, path: string, body?: unknown): APIGatewayProxyEventV2 => ({
  requestContext: { http: { method, path: '' }, authorizer: { jwt: { claims: { sub: 'u1', email: 'e' } } } },
  rawPath: path, body: body ? JSON.stringify(body) : null,
  headers: {}, isBase64Encoded: false, routeKey: '', version: '2.0', rawQueryString: '',
} as unknown as APIGatewayProxyEventV2);

describe('houseMortality handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'u1', email: 'e' });
    vi.mocked(getUserProfile).mockResolvedValue({ userId: 'u1', email: 'e', name: 'T', role: 'owner', farmId: 'f1' });
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
  });

  it('creates mortality detail record', async () => {
    const res = (await handler(ev('POST', '/houses/h1/mortality', {
      date: '2024-06-01', numberDead: 3, suspectedCause: 'disease',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(201);
  });

  it('lists records', async () => {
    vi.mocked(query).mockResolvedValue([{ recordId: 'r1', numberDead: 3 }]);
    const res = (await handler(ev('GET', '/houses/h1/mortality'))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
  });
});
