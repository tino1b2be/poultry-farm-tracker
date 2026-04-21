import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiClient } from '../api/client';
import MetricCard from '../components/dashboard/MetricCard';
import ChartPanel from '../components/dashboard/ChartPanel';

interface HouseDashboardData {
  houseId: string;
  farmId: string;
  name: string;
  isDefault: boolean;
  core: {
    liveBirdCount: number;
    weightedAverageFlockAgeWeeks: number | null;
    totalMortality: number;
    mortalityRate: number | null;
    totalEggsCollected: { today: number; week: number; month: number; allTime: number };
    totalFeedKg: { today: number; week: number; month: number; allTime: number };
  };
  financial: {
    totalEggRevenue: number;
    totalBirdRevenue: number;
    totalRevenue: number;
    totalBirdPurchaseCost: number;
    totalFeedCost: number;
    totalOtherExpenses: number;
    totalCosts: number;
    netProfitOrLoss: number;
  };
  trends: {
    eggProduction: Array<{ date: string; eggs: number }>;
  };
}

const fmt = (v: number | null | undefined, decimals = 2): string | null => {
  if (v === null || v === undefined) return null;
  return Number(v).toFixed(decimals);
};

export default function HouseDashboardPage() {
  const { houseId } = useParams<{ houseId: string }>();
  const [data, setData] = useState<HouseDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!houseId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const { data: d } = await apiClient<HouseDashboardData>(`/houses/${houseId}/dashboard`);
        if (!cancelled) setData(d);
      } catch {
        if (!cancelled) setError('Failed to load house dashboard.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [houseId]);

  const gridStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
    gap: '0.5rem',
    marginBottom: '0.75rem',
  };

  const sectionTitle = (text: string) => (
    <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>
      {text}
    </div>
  );

  if (loading) {
    return <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#666' }}>Loading house dashboard…</div>;
  }

  if (error) {
    return <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#d32f2f' }}>{error}</div>;
  }

  if (!data) return null;

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
        <div>
          <h1 style={{ fontSize: '1.25rem', margin: 0 }}>
            🏘️ {data.name}
            {data.isDefault && (
              <span style={{ fontSize: '0.7rem', background: '#e8f5e9', color: '#2e7d32', padding: '2px 6px', borderRadius: 10, fontWeight: 600, marginLeft: 8, verticalAlign: 'middle' }}>
                DEFAULT
              </span>
            )}
          </h1>
        </div>
        <Link to="/houses" style={{ fontSize: '0.85rem', color: '#2196f3', textDecoration: 'none' }}>
          ← All houses
        </Link>
      </div>

      {sectionTitle('Core Metrics')}
      <div style={gridStyle}>
        <MetricCard label="Live Birds" value={data.core.liveBirdCount} />
        <MetricCard
          label="Avg Flock Age"
          value={data.core.weightedAverageFlockAgeWeeks !== null ? fmt(data.core.weightedAverageFlockAgeWeeks, 1) : null}
          unit="w"
        />
        <MetricCard label="Mortality" value={data.core.totalMortality} />
        <MetricCard
          label="Mortality Rate"
          value={data.core.mortalityRate !== null ? `${fmt(data.core.mortalityRate, 1)}%` : null}
        />
      </div>

      {sectionTitle('Eggs Collected')}
      <div style={gridStyle}>
        <MetricCard label="Today" value={data.core.totalEggsCollected.today} />
        <MetricCard label="This Week" value={data.core.totalEggsCollected.week} />
        <MetricCard label="This Month" value={data.core.totalEggsCollected.month} />
        <MetricCard label="All Time" value={data.core.totalEggsCollected.allTime} />
      </div>

      {sectionTitle('Feed Used')}
      <div style={gridStyle}>
        <MetricCard label="Today" value={fmt(data.core.totalFeedKg.today, 1)} unit="kg" />
        <MetricCard label="This Week" value={fmt(data.core.totalFeedKg.week, 1)} unit="kg" />
        <MetricCard label="This Month" value={fmt(data.core.totalFeedKg.month, 1)} unit="kg" />
        <MetricCard label="All Time" value={fmt(data.core.totalFeedKg.allTime, 1)} unit="kg" />
      </div>

      {sectionTitle('Financials')}
      <div style={gridStyle}>
        <MetricCard label="Egg Revenue" value={`$${fmt(data.financial.totalEggRevenue)}`} />
        <MetricCard label="Bird Sale Revenue" value={`$${fmt(data.financial.totalBirdRevenue)}`} />
        <MetricCard label="Total Revenue" value={`$${fmt(data.financial.totalRevenue)}`} />
        <MetricCard label="Bird Purchase Cost" value={`$${fmt(data.financial.totalBirdPurchaseCost)}`} />
        <MetricCard label="Feed Cost" value={`$${fmt(data.financial.totalFeedCost)}`} />
        <MetricCard label="Other Expenses" value={`$${fmt(data.financial.totalOtherExpenses)}`} />
        <MetricCard label="Total Costs" value={`$${fmt(data.financial.totalCosts)}`} />
        <MetricCard
          label="Profit / Loss"
          value={`$${fmt(data.financial.netProfitOrLoss)}`}
          color={data.financial.netProfitOrLoss >= 0 ? '#4caf50' : '#d32f2f'}
        />
      </div>

      {data.trends.eggProduction.length > 0 && (
        <>
          {sectionTitle('Egg Production Trend')}
          <ChartPanel
            title="Daily Eggs Collected"
            type="line"
            data={data.trends.eggProduction}
            dataKey="eggs"
            color="#ff9800"
          />
        </>
      )}
    </div>
  );
}
