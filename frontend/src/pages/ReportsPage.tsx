import { useState } from 'react';
import { useBatch } from '../contexts/BatchContext';
import { apiClient } from '../api/client';

interface MonthlyReport {
  month: number;
  year: number;
  totalFeedKg: number;
  totalWaterL: number;
  totalMortality: number;
  totalBirdsSold: number;
  totalEggsCollected: number;
  totalSalesRevenue: number;
  totalFeedCost: number;
  totalOtherExpenses: number;
  totalCosts: number;
  profitOrLoss: number;
  homeUseMarketValue?: number;
}

interface BatchReport {
  batchId: string;
  name: string;
  flockType: string;
  core: Record<string, number>;
  financial: Record<string, number | null>;
}

type Tab = 'monthly' | 'batch';

/** Safe number formatting — returns "0" / "0.00" when value is null/undefined */
function fmt(v: number | null | undefined, decimals = 2): string {
  return (v ?? 0).toFixed(decimals);
}

export default function ReportsPage() {
  const { batches, activeBatch } = useBatch();
  const [tab, setTab] = useState<Tab>('monthly');

  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [monthlyData, setMonthlyData] = useState<MonthlyReport | null>(null);
  const [monthlyLoading, setMonthlyLoading] = useState(false);
  const [monthlyError, setMonthlyError] = useState('');

  const [selectedBatchId, setSelectedBatchId] = useState(activeBatch?.batchId || '');
  const [batchData, setBatchData] = useState<BatchReport | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState('');

  const fetchMonthly = async () => {
    setMonthlyLoading(true);
    setMonthlyError('');
    setMonthlyData(null);
    try {
      const { data } = await apiClient<MonthlyReport>(`/farms/monthly-report?month=${month}&year=${year}`);
      setMonthlyData(data);
    } catch (e: unknown) {
      const msg = (e as { message?: string })?.message || 'Failed to load report.';
      setMonthlyError(msg);
    } finally {
      setMonthlyLoading(false);
    }
  };

  const fetchBatchReport = async () => {
    if (!selectedBatchId) return;
    setBatchLoading(true);
    setBatchError('');
    setBatchData(null);
    try {
      const { data } = await apiClient<BatchReport>(`/batches/${selectedBatchId}/report`);
      setBatchData(data);
    } catch (e: unknown) {
      const msg = (e as { message?: string })?.message || 'Failed to load report.';
      setBatchError(msg);
    } finally {
      setBatchLoading(false);
    }
  };

  const tabBtn = (t: Tab, label: string) => (
    <button
      onClick={() => setTab(t)}
      style={{
        flex: 1,
        minHeight: 44,
        padding: '0.5rem',
        border: 'none',
        borderBottom: tab === t ? '3px solid #2196f3' : '3px solid transparent',
        background: 'transparent',
        fontWeight: tab === t ? 700 : 400,
        fontSize: '0.95rem',
        cursor: 'pointer',
        color: tab === t ? '#2196f3' : '#666',
      }}
    >
      {label}
    </button>
  );

  const row = (label: string, value: string | number) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0', borderBottom: '1px solid #f0f0f0', fontSize: '0.9rem' }}>
      <span>{label}</span>
      <span style={{ fontWeight: 600 }}>{value}</span>
    </div>
  );

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 0.75rem' }}>📄 Reports</h1>

      <div style={{ display: 'flex', marginBottom: '1rem' }}>
        {tabBtn('monthly', 'Monthly Summary')}
        {tabBtn('batch', 'Batch Summary')}
      </div>

      {tab === 'monthly' && (
        <div>
          <div style={{ display: 'flex', gap: 8, marginBottom: '0.75rem' }}>
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))} aria-label="Month" style={{ flex: 1, minHeight: 44, padding: '0.5rem', borderRadius: 8, border: '1px solid #ccc', fontSize: '1rem' }}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{new Date(2000, i).toLocaleString('default', { month: 'long' })}</option>
              ))}
            </select>
            <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year" style={{ width: 80, minHeight: 44, padding: '0.5rem', borderRadius: 8, border: '1px solid #ccc', fontSize: '1rem' }} />
            <button onClick={fetchMonthly} aria-label="Load monthly report" style={{ minHeight: 44, padding: '0.5rem 1rem', borderRadius: 8, border: 'none', background: '#2196f3', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '0.95rem' }}>
              Load
            </button>
          </div>
          {monthlyLoading && <div style={{ textAlign: 'center', color: '#666' }}>Loading…</div>}
          {monthlyError && <div style={{ color: '#d32f2f', textAlign: 'center' }}>{monthlyError}</div>}
          {monthlyData && (
            <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
              {row('Feed Used', `${fmt(monthlyData.totalFeedKg, 1)} kg`)}
              {row('Water Used', `${fmt(monthlyData.totalWaterL, 1)} L`)}
              {row('Mortality', monthlyData.totalMortality ?? 0)}
              {row('Birds Sold', monthlyData.totalBirdsSold ?? 0)}
              {row('Eggs Collected', monthlyData.totalEggsCollected ?? 0)}
              {row('Sales Revenue', `$${fmt(monthlyData.totalSalesRevenue)}`)}
              {row('Feed Costs', `$${fmt(monthlyData.totalFeedCost)}`)}
              {row('Other Expenses', `$${fmt(monthlyData.totalOtherExpenses)}`)}
              {row('Total Costs', `$${fmt(monthlyData.totalCosts)}`)}
              {row('Profit / Loss', `$${fmt(monthlyData.profitOrLoss)}`)}
              {monthlyData.homeUseMarketValue != null && row('Home Use Value', `$${fmt(monthlyData.homeUseMarketValue)}`)}
              <button onClick={() => window.print()} aria-label="Print report" style={{ marginTop: '0.75rem', width: '100%', minHeight: 44, borderRadius: 8, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontSize: '0.95rem' }}>
                🖨️ Print / Save PDF
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'batch' && (
        <div>
          <div style={{ display: 'flex', gap: 8, marginBottom: '0.75rem' }}>
            <select value={selectedBatchId} onChange={(e) => setSelectedBatchId(e.target.value)} aria-label="Select batch" style={{ flex: 1, minHeight: 44, padding: '0.5rem', borderRadius: 8, border: '1px solid #ccc', fontSize: '1rem' }}>
              <option value="">Select a batch…</option>
              {batches.map((b) => (
                <option key={b.batchId} value={b.batchId}>{b.name} ({b.status})</option>
              ))}
            </select>
            <button onClick={fetchBatchReport} disabled={!selectedBatchId} aria-label="Load batch report" style={{ minHeight: 44, padding: '0.5rem 1rem', borderRadius: 8, border: 'none', background: selectedBatchId ? '#2196f3' : '#ccc', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '0.95rem' }}>
              Load
            </button>
          </div>
          {batchLoading && <div style={{ textAlign: 'center', color: '#666' }}>Loading…</div>}
          {batchError && <div style={{ color: '#d32f2f', textAlign: 'center' }}>{batchError}</div>}
          {batchData && (
            <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{batchData.name} ({batchData.flockType})</div>
              {batchData.core && Object.entries(batchData.core).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', borderBottom: '1px solid #f0f0f0', fontSize: '0.85rem' }}>
                  <span style={{ textTransform: 'capitalize' }}>{k.replace(/([A-Z])/g, ' $1')}</span>
                  <span style={{ fontWeight: 600 }}>{typeof v === 'number' ? v.toFixed(2) : v ?? 'N/A'}</span>
                </div>
              ))}
              {batchData.financial && Object.entries(batchData.financial).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', borderBottom: '1px solid #f0f0f0', fontSize: '0.85rem' }}>
                  <span style={{ textTransform: 'capitalize' }}>{k.replace(/([A-Z])/g, ' $1')}</span>
                  <span style={{ fontWeight: 600 }}>{v != null ? (typeof v === 'number' ? v.toFixed(2) : v) : 'N/A'}</span>
                </div>
              ))}
              <button onClick={() => window.print()} aria-label="Print report" style={{ marginTop: '0.75rem', width: '100%', minHeight: 44, borderRadius: 8, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontSize: '0.95rem' }}>
                🖨️ Print / Save PDF
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
