import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

vi.mock('../shared/db', () => ({
  farmPK: (farmId: string) => `FARM#${farmId}`,
  batchPK: (farmId: string, batchId: string) => `FARM#${farmId}#BATCH#${batchId}`,
  SK: {
    batch: (batchId: string) => `BATCH#${batchId}`,
  },
  getItem: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../shared/auth', () => ({
  extractClaims: vi.fn(),
  getUserProfile: vi.fn(),
}));

import { handler } from './index';
import { getItem, query } from '../shared/db';
import { extractClaims, getUserProfile } from '../shared/auth';

function makeEvent(overrides: {
  method?: string;
  path?: string;
  queryStringParameters?: Record<string, string>;
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', queryStringParameters } = overrides;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: { jwt: { claims: { sub: 'user-1', email: 'test@example.com' } } },
    },
    rawPath: path,
    queryStringParameters: queryStringParameters ?? null,
    body: null,
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

function setupQueryMock(data: Record<string, Record<string, unknown>[]>) {
  vi.mocked(query).mockImplementation(async (_pk: string, skPrefix?: string) => {
    if (!skPrefix) return [];
    return data[skPrefix] ?? [];
  });
}

const broilerBatch = {
  batchId: 'b1',
  farmId: 'farm-1',
  flockType: 'broiler',
  name: 'Batch One',
  birdsStocked: 100,
  startDate: '2024-01-01',
  initialInvestment: 200,
  chickCost: 150,
  targetMarketWeight: 2.5,
  status: 'active',
};

const layerBatch = {
  ...broilerBatch,
  flockType: 'layer',
  targetMarketWeight: 0,
  expectedLayingAge: 120,
};

describe('reports handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractClaims).mockReturnValue({ userId: 'user-1', email: 'test@example.com' });
    vi.mocked(getUserProfile).mockResolvedValue({
      userId: 'user-1',
      email: 'test@example.com',
      name: 'Test',
      role: 'owner',
      farmId: 'farm-1',
    });
  });

  describe('auth', () => {
    it('returns 401 when JWT claims are missing', async () => {
      vi.mocked(extractClaims).mockImplementation(() => { throw new Error('Missing'); });
      const event = makeEvent({ method: 'GET', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'GET', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('routing', () => {
    it('returns 400 for unsupported routes', async () => {
      const event = makeEvent({ method: 'POST', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });
  });

  // ── Batch Report ──────────────────────────────────────────────────
  describe('GET /batches/{batchId}/report', () => {
    it('returns 404 when batch not found', async () => {
      vi.mocked(getItem).mockResolvedValue(null);
      setupQueryMock({});
      const event = makeEvent({ method: 'GET', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(404);
    });

    it('returns full batch summary metrics for a broiler batch', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: '2024-01-10', feedKg: 5, waterL: 10, mortalityCount: 2 },
          { date: '2024-01-11', feedKg: 6, waterL: 12, mortalityCount: 1 },
        ],
        'FEED#': [{ date: '2024-01-05', totalCost: 50, quantityKg: 25, unitPrice: 2 }],
        'BIRDSALE#': [
          { date: '2024-01-20', quantitySold: 20, pricePerBird: 10, totalRevenue: 200, paymentMethod: 'cash' },
        ],
        'EGGSALE#': [],
        'EXPENSE#': [
          { date: '2024-01-15', category: 'medication', amount: 30 },
          { date: '2024-01-16', category: 'labor', amount: 20 },
        ],
        'MORT#': [],
        'HOMEUSE#': [{ date: '2024-01-18', type: 'bird', quantity: 3, marketValue: 30 }],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.batchId).toBe('b1');
      expect(body.batchName).toBe('Batch One');
      expect(body.flockType).toBe('broiler');
      expect(body.status).toBe('active');

      // Core metrics
      expect(body.core.totalMortality).toBe(3);
      expect(body.core.liveBirdCount).toBe(97);
      expect(body.core.mortalityRate).toBe(3);
      expect(body.core.totalFeedKg).toBe(11);
      expect(body.core.totalWaterL).toBe(22);
      expect(body.core.totalBirdsSold).toBe(20);
      expect(body.core.remainingStock).toBe(74);
      expect(body.core.totalSalesRevenue).toBe(200);
      expect(body.core.totalFeedCost).toBe(50);
      expect(body.core.totalOtherExpenses).toBe(50);
      expect(body.core.totalCosts).toBe(100);
      expect(body.core.profitOrLoss).toBe(100);
      expect(body.core.homeUseMarketValue).toBe(30);

      // Financial
      expect(body.financial.totalInvestment).toBe(450);
      expect(body.financial.roi).toBeCloseTo(22.22, 1);
      expect(body.financial.costPerBird).toBe(1);
      expect(body.financial.revenuePerBirdSold).toBe(10);
      expect(body.financial.profitPerBirdSold).toBe(5);

      // Broiler KPIs present
      expect(body.broilerKpis).not.toBeNull();
      expect(body.broilerKpis.costBreakdown.chicks).toBe(150);
      expect(body.broilerKpis.costBreakdown.feed).toBe(50);

      // Layer KPIs null for broiler
      expect(body.layerKpis).toBeNull();

      // Profit allocation
      expect(body.profitAllocation.reinvestment).toBe(50);
      expect(body.profitAllocation.emergencyReserve).toBe(30);
      expect(body.profitAllocation.parentsSalary).toBe(20);
    });

    it('returns layer KPIs for a layer batch', async () => {
      vi.mocked(getItem).mockResolvedValue(layerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: '2024-01-10', feedKg: 4, waterL: 8, mortalityCount: 0, eggsCollected: 80 },
          { date: '2024-01-11', feedKg: 4, waterL: 8, mortalityCount: 0, eggsCollected: 90 },
        ],
        'FEED#': [{ date: '2024-01-05', totalCost: 40 }],
        'BIRDSALE#': [],
        'EGGSALE#': [{ date: '2024-01-12', cratesSold: 5, pricePerCrate: 10, totalRevenue: 50 }],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.flockType).toBe('layer');
      expect(body.broilerKpis).toBeNull();
      expect(body.layerKpis).not.toBeNull();
      expect(body.layerKpis.eggProductionRate).toBe(85);
      expect(body.layerKpis.eggsPerBirdPerDay).toBe(0.85);
      expect(body.layerKpis.eggRevenueFeedCostRatio).toBe(1.25);
    });

    it('returns zeroed metrics for empty batch', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [],
        'FEED#': [],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.core.liveBirdCount).toBe(100);
      expect(body.core.totalMortality).toBe(0);
      expect(body.core.profitOrLoss).toBe(0);
    });
  });

  // ── Monthly Report ────────────────────────────────────────────────
  describe('GET /farms/monthly-report', () => {
    it('returns 400 when month or year is missing', async () => {
      const event = makeEvent({ method: 'GET', path: '/farms/monthly-report' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('MISSING_PARAMS');
    });

    it('returns 400 when month is invalid', async () => {
      const event = makeEvent({
        method: 'GET',
        path: '/farms/monthly-report',
        queryStringParameters: { month: '13', year: '2024' },
      });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body as string);
      expect(body.error).toBe('INVALID_PARAMS');
    });

    it('returns "no records found" when no data exists', async () => {
      setupQueryMock({});
      const event = makeEvent({
        method: 'GET',
        path: '/farms/monthly-report',
        queryStringParameters: { month: '6', year: '2024' },
      });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.message).toBe('No records found for the selected period');
      expect(body.month).toBe(6);
      expect(body.year).toBe(2024);
    });

    it('computes monthly totals correctly', async () => {
      // Mock query to return data based on GSI-2 prefix
      vi.mocked(query).mockImplementation(async (_pk: string, skPrefix?: string, indexName?: string) => {
        if (indexName !== 'GSI2') return [];
        if (!skPrefix) return [];

        if (skPrefix === 'DAILY#2024-01') {
          return [
            { date: '2024-01-10', feedKg: 5, waterL: 10, mortalityCount: 2, eggsCollected: 50 },
            { date: '2024-01-15', feedKg: 8, waterL: 15, mortalityCount: 1, eggsCollected: 60 },
          ];
        }
        if (skPrefix === 'FEED#2024-01') {
          return [{ date: '2024-01-05', totalCost: 100, quantityKg: 50 }];
        }
        if (skPrefix === 'BIRDSALE#2024-01') {
          return [{ date: '2024-01-20', quantitySold: 10, totalRevenue: 150 }];
        }
        if (skPrefix === 'EGGSALE#2024-01') {
          return [{ date: '2024-01-22', cratesSold: 3, totalRevenue: 45 }];
        }
        if (skPrefix === 'EXPENSE#2024-01') {
          return [{ date: '2024-01-12', category: 'labor', amount: 25 }];
        }
        if (skPrefix === 'MORT#2024-01') {
          return [{ date: '2024-01-10', numberDead: 2 }];
        }
        if (skPrefix === 'HOMEUSE#2024-01') {
          return [{ date: '2024-01-18', type: 'bird', quantity: 1, marketValue: 15 }];
        }
        return [];
      });

      const event = makeEvent({
        method: 'GET',
        path: '/farms/monthly-report',
        queryStringParameters: { month: '1', year: '2024' },
      });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);
      expect(body.month).toBe(1);
      expect(body.year).toBe(2024);
      expect(body.period).toBe('2024-01');
      expect(body.totalFeedKg).toBe(13); // 5 + 8
      expect(body.totalWaterL).toBe(25); // 10 + 15
      expect(body.totalMortality).toBe(3); // 2 + 1
      expect(body.totalEggsCollected).toBe(110); // 50 + 60
      expect(body.totalBirdsSold).toBe(10);
      expect(body.totalBirdSalesRevenue).toBe(150);
      expect(body.totalEggSalesRevenue).toBe(45);
      expect(body.totalSalesRevenue).toBe(195); // 150 + 45
      expect(body.totalFeedCost).toBe(100);
      expect(body.totalOtherExpenses).toBe(25);
      expect(body.totalCosts).toBe(125); // 100 + 25
      expect(body.profitOrLoss).toBe(70); // 195 - 125
      expect(body.totalMortalityFromDetails).toBe(2);
      expect(body.homeUseMarketValue).toBe(15);
    });

    it('queries GSI-2 with correct month prefix', async () => {
      setupQueryMock({});
      const event = makeEvent({
        method: 'GET',
        path: '/farms/monthly-report',
        queryStringParameters: { month: '3', year: '2024' },
      });
      await handler(event);

      // Verify GSI-2 queries were made with correct prefixes
      // 7 batch record types + 6 house record types = 13 total
      const calls = vi.mocked(query).mock.calls;
      expect(calls.length).toBe(13);
      for (const call of calls) {
        expect(call[0]).toBe('FARM#farm-1');
        expect(call[2]).toBe('GSI2');
        expect(call[3]).toBe('GSI2PK');
        expect(call[4]).toBe('GSI2SK');
        expect((call[1] as string).includes('2024-03')).toBe(true);
      }
    });

    it('pads single-digit months correctly', async () => {
      setupQueryMock({});
      const event = makeEvent({
        method: 'GET',
        path: '/farms/monthly-report',
        queryStringParameters: { month: '3', year: '2024' },
      });
      await handler(event);

      const firstCall = vi.mocked(query).mock.calls[0];
      expect((firstCall[1] as string).startsWith('DAILY#2024-03')).toBe(true);
    });
  });
});
