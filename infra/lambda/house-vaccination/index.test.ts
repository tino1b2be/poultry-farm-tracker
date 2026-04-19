import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (f: string) => `FARM#${f}`,
  housePK: (f: string, h: string) => `FARM#${f}#HOUSE#${h}`,
  houseGSI3PK: (h: string) => `HOUSE#${h}`,
  SK: { house: (h: string) => `HOUSE#${h}`, vaccination: (d: string, r: string) => `VAC#${d}#${r}` },
  GSI2SK_H: { vaccination: (d: string, r: string) => `HVAC#${d}#${r}` },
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

describe('houseVaccination handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'u1', email: 'e' });
    vi.mocked(getUserProfile).mockResolvedValue({ userId: 'u1', email: 'e', name: 'T', role: 'owner', farmId: 'f1' });
    vi.mocked(getItem).mockResolvedValue({ houseId: 'h1' });
  });

  it('creates vaccination record', async () => {
    const res = (await handler(ev('POST', '/houses/h1/vaccinations', {
      date: '2024-06-01', vaccineName: 'Newcastle', method: 'oral', dosage: '1 drop',
    }))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(201);
  });

  it('lists vaccinations', async () => {
    vi.mocked(query).mockResolvedValue([{ recordId: 'r1', vaccineName: 'Newcastle' }]);
    const res = (await handler(ev('GET', '/houses/h1/vaccinations'))) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
  });
});
