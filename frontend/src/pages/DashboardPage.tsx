import { useState, useEffect } from 'react';
import { useBatch } from '../contexts/BatchContext';
import { useAuth } from '../contexts/AuthContext';
import { apiClient } from '../api/client';
import ViewToggle from '../components/dashboard/ViewToggle';
import FarmDashboardView from '../components/dashboard/FarmDashboardView';
import BatchSelectorDropdown from '../components/dashboard/BatchSelectorDropdown';
import MetricCard from '../components/dashboard/MetricCard';
import ProfitAllocationViz from '../components/dashboard/ProfitAllocationViz';
import HomeUseSummaryCard from '../components/dashboard/HomeUseSummaryCard';
import ChartPanel from '../components/dashboard/ChartPanel';
import AlertBanner from '../components/dashboard/AlertBanner';

interface DashboardData {
  batchId: string;
  flockType: 'broiler' | 'layer';
  core: {
    liveBirdCount: number;
    totalMortality: number;
    mortalityRate: number;
    totalFeedKg: number;
    totalWaterL: number;
    totalBirdsSold: number;
    remainingStock: number;
    totalSalesRevenue: number;
    totalFeedCost: number;
    totalOtherExpenses: number;
    totalCosts: number;
    profitOrLoss: number;
    homeUseMarketValue: number;
  };
  financial: {
    totalInvestment: number;
    roi: number | null;
    costPerBird: number | null;
    revenuePerBirdSold: number | null;
    profitPerBirdSold: number | null;
  };
  broilerKpis?: {
    fcr: number | null;
    daysRemaining: number;
    projectedRevenue: number;
    retailWholesaleMix: Record<string, number>;
    costBreakdown: Record<string, number>;
  };
  layerKpis?: {
    eggProductionRate: number | null;
    eggsPerBirdPerDay: number | null;
    eggRevenueFeedCostRatio: number | null;
    cratesPerDayAvg: number | null;
  };
  profitAllocation: {
    reinvestment: number;
    emergencyReserve: number;
    parentsSalary: number;
  };
  trends: {
    dailyFeed: Array<Record<string, unknown>>;
    mortalityTrend: Array<Record<string, unknown>>;
    revenueVsExpenses: Array<Record<string, unknown>>;
    cumulativeProfitLoss: Array<Record<string, unknown>>;
    eggProduction: Array<Record<string, unknown>>;
  };
  alerts: Array<{ type: string; message: string }>;
}

const VIEW_STORAGE_KEY = 'dashboard-view-mode';

function getInitialView(): 'farm' | 'batch' {
  try {
    const stored = sessionStorage.getItem(VIEW_STORAGE_KEY);
    if (stored === 'farm' || stored === 'batch') return stored;
  } catch {
    // sessionStorage may be unavailable
  }
  return 'farm';
}

const fmt = (v: number | null | undefined, decimals = 2): string | null => {
  if (v === null || v === undefined) return null;
  return Number(v).toFixed(decimals);
};

export default function DashboardPage() {
  const { activeBatch, loading: batchLoading } = useBatch();
  const { signOut } = useAuth();
  const [activeView, setActiveView] = useState<'farm' | 'batch'>(getInitialView);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleViewChange = (view: 'farm' | 'batch') => {
    setActiveView(view);
    try {
      sessionStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      // sessionStorage may be unavailable
    }
  };

  useEffect(() => {
    if (activeView !== 'batch' || !activeBatch) { setData(null); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const { data: d } = await apiClient<DashboardData>(`/batches/${activeBatch.batchId}/dashboard`);
        if (!cancelled) setData(d);
      } catch {
        if (!cancelled) setError('Failed to load dashboard data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [activeBatch, activeView]);

  if (batchLoading) {
    return <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#666' }}>Loading batches…</div>;
  }

  const gridStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
    gap: '0.5rem',
    marginBottom: '0.75rem',
  };

  const sectionTitle = (text: string) => (
    <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>{text}</div>
  );

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
        <h1 style={{ fontSize: '1.25rem', margin: 0 }}>📊 Dashboard</h1>
        <button
          onClick={signOut}
          aria-label="Sign Out"
          style={{ minHeight: 44, padding: '0.4rem 0.75rem', border: '1px solid #ccc', borderRadius: 8, background: '#fff', cursor: 'pointer', fontSize: '0.85rem' }}
        >
          Sign Out
        </button>
      </div>

      <ViewToggle activeView={activeView} onViewChange={handleViewChange} />

      {activeView === 'farm' && <FarmDashboardView />}

      {activeView === 'batch' && (
        <>
          {!activeBatch ? (
            <div style={{ textAlign: 'center', padding: '2rem 0' }}>
              <p style={{ color: '#666' }}>No active batch. Create a batch to see metrics.</p>
            </div>
          ) : (
            <>
              <BatchSelectorDropdown />

              {loading && <div style={{ textAlign: 'center', color: '#666', padding: '2rem 0' }}>Loading dashboard…</div>}
              {error && <div style={{ color: '#d32f2f', textAlign: 'center', padding: '1rem 0' }}>{error}</div>}

              {data && (
                <>
                  <AlertBanner alerts={data.alerts} />

                  {sectionTitle('Core Metrics')}
                  <div style={gridStyle}>
                    <MetricCard label="Live Birds" value={data.core.liveBirdCount} />
                    <MetricCard label="Mortality" value={`${data.core.totalMortality} (${fmt(data.core.mortalityRate, 1)}%)`} />
                    <MetricCard label="Feed Used" value={fmt(data.core.totalFeedKg, 1)} unit="kg" />
                    <MetricCard label="Water Used" value={fmt(data.core.totalWaterL, 1)} unit="L" />
                    <MetricCard label="Birds Sold" value={data.core.totalBirdsSold} />
                    <MetricCard label="Remaining Stock" value={data.core.remainingStock} />
                    <MetricCard label="Sales Revenue" value={`${fmt(data.core.totalSalesRevenue)}`} />
                    <MetricCard label="Feed Cost" value={`${fmt(data.core.totalFeedCost)}`} />
                    <MetricCard label="Other Expenses" value={`${fmt(data.core.totalOtherExpenses)}`} />
                    <MetricCard label="Total Costs" value={`${fmt(data.core.totalCosts)}`} />
                    <MetricCard label="Profit / Loss" value={`${fmt(data.core.profitOrLoss)}`} color={data.core.profitOrLoss >= 0 ? '#4caf50' : '#d32f2f'} />
                    <MetricCard label="Home Use Value" value={`${fmt(data.core.homeUseMarketValue)}`} />
                  </div>

                  {sectionTitle('Financial Metrics')}
                  <div style={gridStyle}>
                    <MetricCard label="Total Investment" value={`${fmt(data.financial.totalInvestment)}`} />
                    <MetricCard label="ROI" value={data.financial.roi !== null ? `${fmt(data.financial.roi, 1)}%` : null} />
                    <MetricCard label="Cost / Bird" value={data.financial.costPerBird !== null ? `${fmt(data.financial.costPerBird)}` : null} />
                    <MetricCard label="Revenue / Bird Sold" value={data.financial.revenuePerBirdSold !== null ? `${fmt(data.financial.revenuePerBirdSold)}` : null} />
                    <MetricCard label="Profit / Bird Sold" value={data.financial.profitPerBirdSold !== null ? `${fmt(data.financial.profitPerBirdSold)}` : null} />
                  </div>

                  {data.flockType === 'broiler' && data.broilerKpis && (
                    <>
                      {sectionTitle('Broiler KPIs')}
                      <div style={gridStyle}>
                        <MetricCard label="FCR" value={data.broilerKpis.fcr !== null ? fmt(data.broilerKpis.fcr) : null} />
                        <MetricCard label="Days Remaining" value={data.broilerKpis.daysRemaining} />
                        <MetricCard label="Projected Revenue" value={`${fmt(data.broilerKpis.projectedRevenue)}`} />
                      </div>
                      {data.broilerKpis.costBreakdown && (
                        <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.75rem' }}>
                          <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 6 }}>Cost Breakdown</div>
                          {Object.entries(data.broilerKpis.costBreakdown).map(([k, v]) => (
                            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 2 }}>
                              <span style={{ textTransform: 'capitalize' }}>{k}</span>
                              <span>${Number(v).toFixed(2)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {data.flockType === 'layer' && data.layerKpis && (
                    <>
                      {sectionTitle('Layer KPIs')}
                      <div style={gridStyle}>
                        <MetricCard label="Egg Production Rate" value={data.layerKpis.eggProductionRate !== null ? `${fmt(data.layerKpis.eggProductionRate, 1)}%` : null} />
                        <MetricCard label="Eggs/Bird/Day" value={data.layerKpis.eggsPerBirdPerDay !== null ? fmt(data.layerKpis.eggsPerBirdPerDay, 2) : null} />
                        <MetricCard label="Egg Rev / Feed Cost" value={data.layerKpis.eggRevenueFeedCostRatio !== null ? fmt(data.layerKpis.eggRevenueFeedCostRatio, 2) : null} />
                        <MetricCard label="Crates/Day Avg" value={data.layerKpis.cratesPerDayAvg !== null ? fmt(data.layerKpis.cratesPerDayAvg, 1) : null} />
                      </div>
                    </>
                  )}

                  <ProfitAllocationViz
                    reinvestment={data.profitAllocation.reinvestment}
                    emergencyReserve={data.profitAllocation.emergencyReserve}
                    parentsSalary={data.profitAllocation.parentsSalary}
                  />

                  <HomeUseSummaryCard
                    totalItemsWithdrawn={data.core.totalBirdsSold > 0 ? Math.round(data.core.homeUseMarketValue / (data.core.totalSalesRevenue / data.core.totalBirdsSold || 1)) : 0}
                    totalMarketValue={data.core.homeUseMarketValue}
                  />

                  <div style={{ marginTop: '0.75rem' }}>
                    {sectionTitle('Trends')}
                    <ChartPanel title="Daily Feed Consumption" type="line" data={data.trends.dailyFeed} dataKey="feedKg" />
                    <ChartPanel title="Mortality Trend" type="bar" data={data.trends.mortalityTrend} dataKey="mortalityCount" color="#f44336" />
                    <ChartPanel title="Revenue vs Expenses" type="line" data={data.trends.revenueVsExpenses} dataKey="revenue" secondaryDataKey="expenses" color="#4caf50" secondaryColor="#f44336" />
                    <ChartPanel title="Cumulative Profit / Loss" type="line" data={data.trends.cumulativeProfitLoss} dataKey="cumulative" color="#2196f3" />
                    {data.flockType === 'layer' && (
                      <ChartPanel title="Egg Production Trend" type="line" data={data.trends.eggProduction} dataKey="eggsCollected" color="#ff9800" />
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
