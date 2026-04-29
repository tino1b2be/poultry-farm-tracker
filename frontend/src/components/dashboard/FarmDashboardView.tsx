import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useHouse } from '../../contexts/HouseContext';
import DateRangeSelector from './DateRangeSelector';
import MetricCard from './MetricCard';
import ProfitAllocationViz from './ProfitAllocationViz';
import ChartPanel from './ChartPanel';

export interface FarmDashboardData {
  activeBatchCount: number;
  activeHouseCount?: number;
  core: {
    totalLiveBirds: number;
    totalMortality: number;
    totalFeedKg: number;
    totalWaterL: number;
    totalBirdsSold: number;
    totalRemainingStock: number;
    totalSalesRevenue: number;
    totalFeedCost: number;
    totalOtherExpenses: number;
    totalCosts: number;
    totalProfitOrLoss: number;
    totalHomeUseMarketValue: number;
  };
  breakdown?: {
    broilers: { liveBirds: number; revenue: number; costs: number; profitOrLoss: number };
    layers: { liveBirds: number; revenue: number; costs: number; profitOrLoss: number };
  };
  financial: {
    totalInvestment: number;
    overallROI: number | null;
    overallCostPerBird: number;
  };
  profitAllocation: {
    reinvestment: number;
    emergencyReserve: number;
    parentsSalary: number;
  };
  trends: {
    dailyFeed: Array<{ date: string; feedKg: number }>;
    revenueVsExpenses: Array<{ date: string; revenue: number; expenses: number }>;
    cumulativeProfitLoss: Array<{ date: string; value: number }>;
  };
  alerts?: Array<{ type: string; houseId: string; houseName: string; message: string }>;
}

const fmt = (v: number | null | undefined, decimals = 2): string | null => {
  if (v === null || v === undefined) return null;
  return Number(v).toFixed(decimals);
};

export default function FarmDashboardView() {
  const navigate = useNavigate();
  const { houses } = useHouse();
  const activeHouses = houses.filter((h) => h.status === 'active' && !h.isDefault);
  const [data, setData] = useState<FarmDashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
        const qs = params.toString();
        const path = `/farms/dashboard${qs ? `?${qs}` : ''}`;
        const { data: d } = await apiClient<FarmDashboardData>(path);
        if (!cancelled) setData(d);
      } catch {
        if (!cancelled) setError('Failed to load farm dashboard data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [startDate, endDate]);

  const handleDateChange = (start: string | null, end: string | null) => {
    setStartDate(start);
    setEndDate(end);
  };

  const gridStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
    gap: '0.5rem',
    marginBottom: '0.75rem',
  };

  const sectionTitle = (text: string) => (
    <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>{text}</div>
  );

  if (loading && !data) {
    return (
      <div>
        <DateRangeSelector startDate={startDate} endDate={endDate} onChange={handleDateChange} />
        <div style={{ textAlign: 'center', color: '#666', padding: '2rem 0' }}>Loading farm dashboard…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <DateRangeSelector startDate={startDate} endDate={endDate} onChange={handleDateChange} />
        <div style={{ color: '#d32f2f', textAlign: 'center', padding: '1rem 0' }}>{error}</div>
      </div>
    );
  }

  if (data && data.activeBatchCount === 0 && (data.activeHouseCount ?? 0) === 0) {
    return (
      <div>
        <DateRangeSelector startDate={startDate} endDate={endDate} onChange={handleDateChange} />
        <div style={{ textAlign: 'center', padding: '2rem 0' }}>
          <p style={{ color: '#666' }}>No active flocks or houses. Create a batch or house to see farm-wide metrics.</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div>
      <DateRangeSelector startDate={startDate} endDate={endDate} onChange={handleDateChange} />

      {loading && <div style={{ textAlign: 'center', color: '#666', padding: '0.5rem 0' }}>Updating…</div>}

      {/* ── Upcoming laying alerts ── */}
      {data.alerts && data.alerts.length > 0 && (
        <div style={{ marginBottom: '0.75rem' }}>
          {data.alerts.map((alert, i) => (
            <div
              key={i}
              onClick={() => navigate(`/houses/${alert.houseId}/dashboard`)}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem',
                padding: '0.6rem 0.75rem', borderRadius: 8, marginBottom: 6,
                background: '#e8f5e9', border: '1px solid #a5d6a7',
                fontSize: '0.85rem', cursor: 'pointer',
              }}
            >
              <span>🥚</span>
              <span style={{ flex: 1 }}>{alert.message}</span>
              <span style={{ color: '#2196f3', fontSize: '0.8rem' }}>View →</span>
            </div>
          ))}
        </div>
      )}

      {/* ── Broiler / Layer breakdown ── */}
      {data.breakdown && (data.breakdown.broilers.liveBirds > 0 || data.breakdown.layers.liveBirds > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.75rem' }}>
          {data.breakdown.broilers.liveBirds > 0 && (
            <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: 10, padding: '0.75rem' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '0.5rem', color: '#e65100' }}>
                🐔 Broilers
              </div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Live Birds</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.4rem' }}>{data.breakdown.broilers.liveBirds}</div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Revenue</div>
              <div style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.4rem' }}>{fmt(data.breakdown.broilers.revenue)}</div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Costs</div>
              <div style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.4rem' }}>{fmt(data.breakdown.broilers.costs)}</div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Profit / Loss</div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: data.breakdown.broilers.profitOrLoss >= 0 ? '#4caf50' : '#d32f2f' }}>
                {fmt(data.breakdown.broilers.profitOrLoss)}
              </div>
            </div>
          )}
          {data.breakdown.layers.liveBirds > 0 && (
            <div style={{ background: '#f3e5f5', border: '1px solid #ce93d8', borderRadius: 10, padding: '0.75rem' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '0.5rem', color: '#6a1b9a' }}>
                🥚 Layers
              </div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Live Birds</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.4rem' }}>{data.breakdown.layers.liveBirds}</div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Revenue</div>
              <div style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.4rem' }}>{fmt(data.breakdown.layers.revenue)}</div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Costs</div>
              <div style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.4rem' }}>{fmt(data.breakdown.layers.costs)}</div>
              <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 2 }}>Profit / Loss</div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: data.breakdown.layers.profitOrLoss >= 0 ? '#4caf50' : '#d32f2f' }}>
                {fmt(data.breakdown.layers.profitOrLoss)}
              </div>
              {/* Quick links to individual house dashboards */}
              {activeHouses.length > 0 && (
                <div style={{ marginTop: '0.5rem', borderTop: '1px solid #e1bee7', paddingTop: '0.5rem' }}>
                  {activeHouses.map((h) => (
                    <button
                      key={h.houseId}
                      onClick={() => navigate(`/houses/${h.houseId}/dashboard`)}
                      style={{
                        display: 'block', width: '100%', textAlign: 'left',
                        padding: '4px 0', border: 'none', background: 'transparent',
                        color: '#6a1b9a', fontSize: '0.78rem', cursor: 'pointer',
                        fontWeight: 600,
                      }}
                    >
                      {h.isMolting ? '🔄' : '🏘️'} {h.name} →
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sectionTitle('Farm Totals')}
      <div style={gridStyle}>
        <MetricCard label="Live Birds" value={data.core.totalLiveBirds} />
        <MetricCard label="Mortality" value={data.core.totalMortality} />
        <MetricCard label="Feed Used" value={fmt(data.core.totalFeedKg, 1)} unit="kg" />
        <MetricCard label="Water Used" value={fmt(data.core.totalWaterL, 1)} unit="L" />
        <MetricCard label="Birds Sold" value={data.core.totalBirdsSold} />
        <MetricCard label="Remaining Stock" value={data.core.totalRemainingStock} />
        <MetricCard label="Sales Revenue" value={`${fmt(data.core.totalSalesRevenue)}`} />
        <MetricCard label="Feed Cost" value={`${fmt(data.core.totalFeedCost)}`} />
        <MetricCard label="Other Expenses" value={`${fmt(data.core.totalOtherExpenses)}`} />
        <MetricCard label="Total Costs" value={`${fmt(data.core.totalCosts)}`} />
        <MetricCard label="Profit / Loss" value={`${fmt(data.core.totalProfitOrLoss)}`} color={data.core.totalProfitOrLoss >= 0 ? '#4caf50' : '#d32f2f'} />
        <MetricCard label="Home Use Value" value={`${fmt(data.core.totalHomeUseMarketValue)}`} />
      </div>

      {sectionTitle('Financial Metrics')}
      <div style={gridStyle}>
        <MetricCard label="Total Investment" value={`${fmt(data.financial.totalInvestment)}`} />
        <MetricCard label="ROI" value={data.financial.overallROI !== null ? `${fmt(data.financial.overallROI, 1)}%` : null} />
        <MetricCard label="Cost / Bird" value={`${fmt(data.financial.overallCostPerBird)}`} />
      </div>

      <ProfitAllocationViz
        reinvestment={data.profitAllocation.reinvestment}
        emergencyReserve={data.profitAllocation.emergencyReserve}
        parentsSalary={data.profitAllocation.parentsSalary}
      />

      <div style={{ marginTop: '0.75rem' }}>
        {sectionTitle('Trends')}
        <ChartPanel title="Combined Feed Consumption" type="line" data={data.trends.dailyFeed} dataKey="feedKg" />
        <ChartPanel title="Revenue vs Expenses" type="line" data={data.trends.revenueVsExpenses} dataKey="revenue" secondaryDataKey="expenses" color="#4caf50" secondaryColor="#f44336" />
        <ChartPanel title="Cumulative Profit / Loss" type="line" data={data.trends.cumulativeProfitLoss} dataKey="value" color="#2196f3" />
      </div>
    </div>
  );
}
