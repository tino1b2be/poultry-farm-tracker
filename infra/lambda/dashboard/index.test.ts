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
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/' } = overrides;
  return {
    requestContext: {
      http: { method, path: '' },
      authorizer: { jwt: { claims: { sub: 'user-1', email: 'test@example.com' } } },
    },
    rawPath: path,
    body: null,
    headers: {},
    isBase64Encoded: false,
    routeKey: '',
    version: '2.0',
    rawQueryString: '',
  } as unknown as APIGatewayProxyEventV2;
}

// Helper to set up query mock that returns different results per SK prefix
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

describe('dashboard handler', () => {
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
      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(401);
    });

    it('returns 403 when user has no farm profile', async () => {
      vi.mocked(getUserProfile).mockResolvedValue(null);
      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(403);
    });
  });

  describe('routing', () => {
    it('returns 400 for unsupported routes', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      const event = makeEvent({ method: 'POST', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(400);
    });

    it('returns 404 when batch not found', async () => {
      vi.mocked(getItem).mockResolvedValue(null);
      setupQueryMock({});
      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(404);
    });
  });

  describe('GET /batches/{batchId}/dashboard — broiler with data', () => {
    it('computes all core, financial, and broiler KPI metrics correctly', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: '2024-01-10', feedKg: 5, waterL: 10, mortalityCount: 2 },
          { date: '2024-01-11', feedKg: 6, waterL: 12, mortalityCount: 1 },
        ],
        'FEED#': [
          { date: '2024-01-05', totalCost: 50, quantityKg: 25, unitPrice: 2 },
        ],
        'BIRDSALE#': [
          { date: '2024-01-20', quantitySold: 20, pricePerBird: 10, totalRevenue: 200, paymentMethod: 'cash' },
        ],
        'EGGSALE#': [],
        'EXPENSE#': [
          { date: '2024-01-15', category: 'medication', amount: 30 },
          { date: '2024-01-16', category: 'labor', amount: 20 },
        ],
        'MORT#': [],
        'HOMEUSE#': [
          { date: '2024-01-18', type: 'bird', quantity: 3, marketValue: 30 },
        ],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);

      // Core metrics
      expect(body.batchId).toBe('b1');
      expect(body.flockType).toBe('broiler');
      expect(body.core.totalMortality).toBe(3); // 2 + 1
      expect(body.core.liveBirdCount).toBe(97); // 100 - 3
      expect(body.core.mortalityRate).toBe(3); // (3/100)*100
      expect(body.core.totalFeedKg).toBe(11); // 5 + 6
      expect(body.core.totalWaterL).toBe(22); // 10 + 12
      expect(body.core.totalBirdsSold).toBe(20);
      expect(body.core.remainingStock).toBe(74); // 97 - 20 - 3
      expect(body.core.totalSalesRevenue).toBe(200);
      expect(body.core.totalFeedCost).toBe(50);
      expect(body.core.totalOtherExpenses).toBe(50); // 30 + 20
      expect(body.core.totalCosts).toBe(100); // 50 + 50
      expect(body.core.profitOrLoss).toBe(100); // 200 - 100
      expect(body.core.homeUseMarketValue).toBe(30);

      // Financial metrics
      expect(body.financial.totalInvestment).toBe(450); // 200 + 150 + 50 + 50
      expect(body.financial.roi).toBeCloseTo(22.22, 1); // (100/450)*100
      expect(body.financial.costPerBird).toBe(1); // 100/100
      expect(body.financial.revenuePerBirdSold).toBe(10); // 200/20
      expect(body.financial.profitPerBirdSold).toBe(5); // 100/20

      // Broiler KPIs
      expect(body.broilerKpis).not.toBeNull();
      expect(body.broilerKpis.costBreakdown.chicks).toBe(150);
      expect(body.broilerKpis.costBreakdown.feed).toBe(50);
      expect(body.broilerKpis.costBreakdown.medication).toBe(30);
      expect(body.broilerKpis.costBreakdown.other).toBe(20);

      // Layer KPIs should be null for broiler
      expect(body.layerKpis).toBeNull();

      // Profit allocation (profit = 100)
      expect(body.profitAllocation.reinvestment).toBe(50);
      expect(body.profitAllocation.emergencyReserve).toBe(30);
      expect(body.profitAllocation.parentsSalary).toBe(20);
    });
  });

  describe('GET /batches/{batchId}/dashboard — layer with data', () => {
    it('computes layer KPIs correctly', async () => {
      vi.mocked(getItem).mockResolvedValue(layerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: '2024-01-10', feedKg: 4, waterL: 8, mortalityCount: 0, eggsCollected: 80 },
          { date: '2024-01-11', feedKg: 4, waterL: 8, mortalityCount: 0, eggsCollected: 90 },
        ],
        'FEED#': [{ date: '2024-01-05', totalCost: 40 }],
        'BIRDSALE#': [],
        'EGGSALE#': [
          { date: '2024-01-12', cratesSold: 5, pricePerCrate: 10, totalRevenue: 50 },
        ],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);

      expect(body.flockType).toBe('layer');
      expect(body.broilerKpis).toBeNull();
      expect(body.layerKpis).not.toBeNull();

      // totalEggs = 80 + 90 = 170, liveBirdCount = 100, daysWithEntries = 2
      // eggProductionRate = (170 / (100 * 2)) * 100 = 85
      expect(body.layerKpis.eggProductionRate).toBe(85);
      // eggsPerBirdPerDay = 170 / (100 * 2) = 0.85
      expect(body.layerKpis.eggsPerBirdPerDay).toBe(0.85);
      // eggRevenueFeedCostRatio = 50 / 40 = 1.25
      expect(body.layerKpis.eggRevenueFeedCostRatio).toBe(1.25);
      // cratesPerDayAvg = (170 / 30) / 2 ≈ 2.83
      expect(body.layerKpis.cratesPerDayAvg).toBeCloseTo(2.83, 2);

      // Egg production trend
      expect(body.trends.eggProduction).toHaveLength(2);
      expect(body.trends.eggProduction[0].eggs).toBe(80);
    });
  });

  describe('division-by-zero handling', () => {
    it('returns null for financial metrics when divisors are zero', async () => {
      const emptyBatch = { ...broilerBatch, birdsStocked: 0, initialInvestment: 0, chickCost: 0 };
      vi.mocked(getItem).mockResolvedValue(emptyBatch);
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

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);

      // birdsStocked = 0
      expect(body.core.mortalityRate).toBe(0);
      expect(body.financial.costPerBird).toBeNull();
      // totalBirdsSold = 0
      expect(body.financial.revenuePerBirdSold).toBeNull();
      expect(body.financial.profitPerBirdSold).toBeNull();
      // totalInvestment = 0
      expect(body.financial.roi).toBeNull();
    });
  });

  describe('empty batch (no records)', () => {
    it('returns zeroed metrics and empty trends', async () => {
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

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      expect(result.statusCode).toBe(200);

      const body = JSON.parse(result.body as string);

      expect(body.core.liveBirdCount).toBe(100);
      expect(body.core.totalMortality).toBe(0);
      expect(body.core.totalFeedKg).toBe(0);
      expect(body.core.totalSalesRevenue).toBe(0);
      expect(body.core.profitOrLoss).toBe(0);
      expect(body.trends.dailyFeed).toEqual([]);
      expect(body.trends.mortalityTrend).toEqual([]);
      expect(body.trends.revenueVsExpenses).toEqual([]);
      expect(body.trends.cumulativeProfitLoss).toEqual([]);
      expect(body.alerts).toEqual([]);
    });
  });

  describe('profit allocation', () => {
    it('uses zero when profit is negative (no allocation on loss)', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [],
        'FEED#': [{ date: '2024-01-05', totalCost: 500 }],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      expect(body.core.profitOrLoss).toBe(-500);
      expect(body.profitAllocation.reinvestment).toBe(0);
      expect(body.profitAllocation.emergencyReserve).toBe(0);
      expect(body.profitAllocation.parentsSalary).toBe(0);
    });
  });

  describe('trends', () => {
    it('builds sorted daily feed and mortality trends', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: '2024-01-12', feedKg: 7, waterL: 14, mortalityCount: 0 },
          { date: '2024-01-10', feedKg: 5, waterL: 10, mortalityCount: 2 },
          { date: '2024-01-11', feedKg: 6, waterL: 12, mortalityCount: 1 },
        ],
        'FEED#': [],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      // Should be sorted by date ascending
      expect(body.trends.dailyFeed[0].date).toBe('2024-01-10');
      expect(body.trends.dailyFeed[1].date).toBe('2024-01-11');
      expect(body.trends.dailyFeed[2].date).toBe('2024-01-12');

      expect(body.trends.mortalityTrend[0].count).toBe(2);
      expect(body.trends.mortalityTrend[1].count).toBe(1);
      expect(body.trends.mortalityTrend[2].count).toBe(0);
    });

    it('builds cumulative profit/loss trend', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [],
        'FEED#': [
          { date: '2024-01-05', totalCost: 50 },
        ],
        'BIRDSALE#': [
          { date: '2024-01-10', quantitySold: 10, pricePerBird: 10, totalRevenue: 100 },
        ],
        'EGGSALE#': [],
        'EXPENSE#': [
          { date: '2024-01-05', category: 'labor', amount: 20 },
        ],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      // Date 2024-01-05: revenue=0, expenses=50+20=70 → cumulative = -70
      // Date 2024-01-10: revenue=100, expenses=0 → cumulative = -70 + 100 = 30
      expect(body.trends.cumulativeProfitLoss).toHaveLength(2);
      expect(body.trends.cumulativeProfitLoss[0]).toEqual({ date: '2024-01-05', value: -70 });
      expect(body.trends.cumulativeProfitLoss[1]).toEqual({ date: '2024-01-10', value: 30 });
    });
  });

  describe('alerts', () => {
    it('generates high_mortality alert when 7-day rolling rate > 5%', async () => {
      // Use a recent date so the 7-day window captures entries
      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: yesterday, feedKg: 5, waterL: 10, mortalityCount: 6 },
          { date: today, feedKg: 5, waterL: 10, mortalityCount: 0 },
        ],
        'FEED#': [],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      const mortalityAlert = body.alerts.find((a: any) => a.type === 'high_mortality');
      expect(mortalityAlert).toBeDefined();
      expect(mortalityAlert.message).toContain('5%');
    });

    it('generates low_egg_production alert for layers below 80%', async () => {
      vi.mocked(getItem).mockResolvedValue(layerBatch);
      setupQueryMock({
        'DAILY#': [
          // 100 birds, 1 day, 50 eggs → rate = 50%
          { date: '2024-01-10', feedKg: 4, waterL: 8, mortalityCount: 0, eggsCollected: 50 },
        ],
        'FEED#': [],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      const eggAlert = body.alerts.find((a: any) => a.type === 'low_egg_production');
      expect(eggAlert).toBeDefined();
      expect(eggAlert.message).toContain('80%');
    });

    it('generates vaccination_due alert when vaccination is within 3 days', async () => {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [],
        'FEED#': [],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [
          { date: tomorrow, vaccineName: 'Newcastle', method: 'oral', dosage: '1ml' },
        ],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      const vacAlert = body.alerts.find((a: any) => a.type === 'vaccination_due');
      expect(vacAlert).toBeDefined();
      expect(vacAlert.message).toContain('Newcastle');
    });

    it('generates batch_ending_soon alert for broiler near 56-day end', async () => {
      // Set startDate so that today is day 51 (5 days remaining)
      const today = new Date();
      const startMs = today.getTime() - 50 * 86400000; // 50 days ago → birdAge = 51
      const startDate = new Date(startMs).toISOString().slice(0, 10);

      vi.mocked(getItem).mockResolvedValue({ ...broilerBatch, startDate });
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

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      const batchAlert = body.alerts.find((a: any) => a.type === 'batch_ending_soon');
      expect(batchAlert).toBeDefined();
      expect(batchAlert.message).toContain('56-day cycle end');
    });

    it('does not generate batch_ending_soon for layers', async () => {
      const today = new Date();
      const startMs = today.getTime() - 50 * 86400000;
      const startDate = new Date(startMs).toISOString().slice(0, 10);

      vi.mocked(getItem).mockResolvedValue({ ...layerBatch, startDate });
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

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      const batchAlert = body.alerts.find((a: any) => a.type === 'batch_ending_soon');
      expect(batchAlert).toBeUndefined();
    });
  });

  describe('FCR calculation', () => {
    it('computes FCR correctly for broiler', async () => {
      vi.mocked(getItem).mockResolvedValue(broilerBatch);
      setupQueryMock({
        'DAILY#': [
          { date: '2024-01-10', feedKg: 100, waterL: 50, mortalityCount: 0 },
        ],
        'FEED#': [],
        'BIRDSALE#': [],
        'EGGSALE#': [],
        'EXPENSE#': [],
        'MORT#': [],
        'HOMEUSE#': [],
        'VAC#': [],
      });

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      // FCR = totalFeedKg / (liveBirdCount * targetMarketWeight)
      // = 100 / (100 * 2.5) = 0.4
      expect(body.broilerKpis.fcr).toBe(0.4);
    });

    it('returns null FCR when liveBirdCount is 0', async () => {
      vi.mocked(getItem).mockResolvedValue({ ...broilerBatch, birdsStocked: 0 });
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

      const event = makeEvent({ method: 'GET', path: '/batches/b1/dashboard' });
      const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
      const body = JSON.parse(result.body as string);

      expect(body.broilerKpis.fcr).toBeNull();
    });
  });
});
