import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiClient } from '../api/client';
import MetricCard from '../components/dashboard/MetricCard';
import ChartPanel from '../components/dashboard/ChartPanel';

interface HouseDashboardData {
  houseId: string;
  farmId: string;
  name: string;
  isDefault: boolean;
  isMolting: boolean;
  moltStartDate: string | null;
  moltEndDate: string | null;
  core: {
    liveBirdCount: number;
    producingBirds: number;
    preLayBirds: number;
    weightedAverageFlockAgeWeeks: number | null;
    totalMortality: number;
    mortalityRate: number | null;
    henDayProduction: number | null;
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
  alerts: Array<{ type: string; message: string }>;
}

const fmt = (v: number | null | undefined, decimals = 2): string | null => {
  if (v === null || v === undefined) return null;
  return Number(v).toFixed(decimals);
};

const ALERT_ICONS: Record<string, string> = {
  high_mortality: '⚠️',
  flock_approaching_lay: '🥚',
  low_production: '📉',
};

const ALERT_COLORS: Record<string, string> = {
  high_mortality: '#fff3e0',
  flock_approaching_lay: '#e8f5e9',
  low_production: '#fce4ec',
};

export default function HouseDashboardPage() {
  const { houseId } = useParams<{ houseId: string }>();
  const [data, setData] = useState<HouseDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moltSaving, setMoltSaving] = useState(false);
  const [moltMsg, setMoltMsg] = useState('');

  const load = useCallback(async () => {
    if (!houseId) return;
    setLoading(true);
    setError('');
    try {
      const { data: d } = await apiClient<HouseDashboardData>(`/houses/${houseId}/dashboard`);
      setData(d);
    } catch {
      setError('Failed to load house dashboard.');
    } finally {
      setLoading(false);
    }
  }, [houseId]);

  useEffect(() => { load(); }, [load]);

  const toggleMolting = async () => {
    if (!data || !houseId) return;
    setMoltSaving(true);
    setMoltMsg('');
    try {
      const newMolting = !data.isMolting;
      await apiClient(`/houses/${houseId}`, {
        method: 'PUT',
        body: {
          isMolting: newMolting,
          moltStartDate: newMolting ? new Date().toISOString().slice(0, 10) : null,
          moltEndDate: newMolting ? null : new Date().toISOString().slice(0, 10),
        },
      });
      setMoltMsg(newMolting ? 'Molting started' : 'Molting ended');
      await load();
      setTimeout(() => setMoltMsg(''), 3000);
    } catch {
      setMoltMsg('Failed to update molting status');
    } finally {
      setMoltSaving(false);
    }
  };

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

  if (loading) return (
    <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#666' }}>Loading house dashboard…</div>
  );
  if (error) return (
    <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#d32f2f' }}>{error}</div>
  );
  if (!data) return null;

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>

      {/* Header */}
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

      {/* Molting banner + toggle */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0.75rem 1rem', borderRadius: 10, marginBottom: '0.75rem',
        background: data.isMolting ? '#fff8e1' : '#f5f5f5',
        border: `1px solid ${data.isMolting ? '#ffe082' : '#e0e0e0'}`,
      }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', color: data.isMolting ? '#e65100' : '#555' }}>
            {data.isMolting ? '🔄 Molting in progress' : '🐔 Active production'}
          </div>
          {data.isMolting && data.moltStartDate && (
            <div style={{ fontSize: '0.78rem', color: '#888', marginTop: 2 }}>
              Started {data.moltStartDate}
            </div>
          )}
          {!data.isMolting && data.moltEndDate && (
            <div style={{ fontSize: '0.78rem', color: '#888', marginTop: 2 }}>
              Last molt ended {data.moltEndDate}
            </div>
          )}
          {moltMsg && (
            <div style={{ fontSize: '0.78rem', color: '#2e7d32', marginTop: 2 }}>{moltMsg}</div>
          )}
        </div>
        <button
          onClick={toggleMolting}
          disabled={moltSaving}
          style={{
            minHeight: 36, padding: '0.4rem 0.75rem', borderRadius: 8, fontSize: '0.8rem',
            fontWeight: 600, cursor: moltSaving ? 'not-allowed' : 'pointer',
            border: `1px solid ${data.isMolting ? '#ff9800' : '#9e9e9e'}`,
            background: '#fff', color: data.isMolting ? '#e65100' : '#555',
            opacity: moltSaving ? 0.6 : 1,
          }}
        >
          {moltSaving ? '…' : data.isMolting ? 'End Molt' : 'Start Molt'}
        </button>
      </div>

      {/* Alerts */}
      {data.alerts && data.alerts.length > 0 && (
        <div style={{ marginBottom: '0.75rem' }}>
          {data.alerts.map((alert, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'flex-start', gap: '0.5rem',
              padding: '0.6rem 0.75rem', borderRadius: 8, marginBottom: 6,
              background: ALERT_COLORS[alert.type] ?? '#fff3e0',
              border: '1px solid rgba(0,0,0,0.08)',
              fontSize: '0.85rem',
            }}>
              <span>{ALERT_ICONS[alert.type] ?? '⚠️'}</span>
              <span>{alert.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Flock composition */}
      {sectionTitle('Flock')}
      <div style={gridStyle}>
        <MetricCard label="Live Birds" value={data.core.liveBirdCount} />
        <MetricCard label="Laying Birds" value={data.core.producingBirds} />
        <MetricCard label="Pre-lay Pullets" value={data.core.preLayBirds} />
        <MetricCard
          label="Avg Age"
          value={data.core.weightedAverageFlockAgeWeeks !== null ? fmt(data.core.weightedAverageFlockAgeWeeks, 1) : null}
          unit="w"
        />
        <MetricCard label="Mortality" value={data.core.totalMortality} />
        <MetricCard
          label="Mortality Rate"
          value={data.core.mortalityRate !== null ? `${fmt(data.core.mortalityRate, 1)}%` : null}
        />
      </div>

      {/* Egg production */}
      {sectionTitle('Egg Production')}
      <div style={gridStyle}>
        <MetricCard label="Today" value={data.core.totalEggsCollected.today} />
        <MetricCard label="This Week" value={data.core.totalEggsCollected.week} />
        <MetricCard label="This Month" value={data.core.totalEggsCollected.month} />
        <MetricCard label="All Time" value={data.core.totalEggsCollected.allTime} />
      </div>

      {/* Hen-day production KPI */}
      {data.core.henDayProduction !== null && (
        <div style={{
          padding: '0.75rem 1rem', borderRadius: 10, marginBottom: '0.75rem',
          background: data.core.henDayProduction >= 70 ? '#e8f5e9' : '#fce4ec',
          border: `1px solid ${data.core.henDayProduction >= 70 ? '#a5d6a7' : '#f48fb1'}`,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <div>
            <div style={{ fontSize: '0.78rem', color: '#666' }}>Hen-Day Production (7-day avg)</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: data.core.henDayProduction >= 70 ? '#2e7d32' : '#c62828' }}>
              {fmt(data.core.henDayProduction, 1)}%
            </div>
          </div>
          <div style={{ fontSize: '0.75rem', color: '#888', textAlign: 'right' }}>
            Target: ≥70%<br />
            Based on {data.core.producingBirds} laying birds
          </div>
        </div>
      )}

      {/* Feed */}
      {sectionTitle('Feed Used')}
      <div style={gridStyle}>
        <MetricCard label="Today" value={fmt(data.core.totalFeedKg.today, 1)} unit="kg" />
        <MetricCard label="This Week" value={fmt(data.core.totalFeedKg.week, 1)} unit="kg" />
        <MetricCard label="This Month" value={fmt(data.core.totalFeedKg.month, 1)} unit="kg" />
        <MetricCard label="All Time" value={fmt(data.core.totalFeedKg.allTime, 1)} unit="kg" />
      </div>

      {/* Financials */}
      {sectionTitle('Financials')}
      <div style={gridStyle}>
        <MetricCard label="Egg Revenue" value={`${fmt(data.financial.totalEggRevenue)}`} />
        <MetricCard label="Bird Revenue" value={`${fmt(data.financial.totalBirdRevenue)}`} />
        <MetricCard label="Total Revenue" value={`${fmt(data.financial.totalRevenue)}`} />
        <MetricCard label="Bird Cost" value={`${fmt(data.financial.totalBirdPurchaseCost)}`} />
        <MetricCard label="Feed Cost" value={`${fmt(data.financial.totalFeedCost)}`} />
        <MetricCard label="Other Expenses" value={`${fmt(data.financial.totalOtherExpenses)}`} />
        <MetricCard label="Total Costs" value={`${fmt(data.financial.totalCosts)}`} />
        <MetricCard
          label="Profit / Loss"
          value={`${fmt(data.financial.netProfitOrLoss)}`}
          color={data.financial.netProfitOrLoss >= 0 ? '#4caf50' : '#d32f2f'}
        />
      </div>

      {/* Trend chart */}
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
