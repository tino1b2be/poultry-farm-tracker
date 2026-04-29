import { useState } from 'react';
import { useBatch } from '../contexts/BatchContext';
import { useAuth } from '../contexts/AuthContext';
import { apiClient } from '../api/client';
import { useNavigate } from 'react-router-dom';

interface NewBatchForm {
  flockType: 'broiler' | 'layer';
  name: string;
  birdsStocked: string;
  startDate: string;
  initialInvestment: string;
  chickCost: string;
  targetMarketWeight: string;
  expectedLayingAge: string;
}

export default function BatchListPage() {
  const { batches, refreshBatches, setActiveBatch } = useBatch();
  const { farm } = useAuth();
  const navigate = useNavigate();
  const role = farm?.role ?? 'viewer';

  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState<NewBatchForm>({
    flockType: 'broiler', name: '', birdsStocked: '', startDate: new Date().toISOString().slice(0, 10),
    initialInvestment: '', chickCost: '', targetMarketWeight: '', expectedLayingAge: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);

  // Comparison state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareData, setCompareData] = useState<Record<string, unknown>[] | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  const activeBatches = batches.filter((b) => b.status === 'active');
  const archivedBatches = batches.filter((b) => b.status === 'archived');

  const handleCreate = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await apiClient('/batches', {
        method: 'POST',
        body: {
          flockType: form.flockType,
          name: form.name || undefined,
          birdsStocked: Number(form.birdsStocked),
          startDate: form.startDate,
          initialInvestment: Number(form.initialInvestment),
          chickCost: Number(form.chickCost),
          targetMarketWeight: form.flockType === 'broiler' ? Number(form.targetMarketWeight) || null : null,
          expectedLayingAge: form.flockType === 'layer' ? Number(form.expectedLayingAge) || null : null,
        },
      });
      setSuccess('Batch created!');
      setShowNew(false);
      await refreshBatches();
    } catch (e: unknown) {
      setError((e as { message?: string })?.message || 'Failed to create batch.');
    } finally {
      setSaving(false);
    }
  };

  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);

  const handleArchive = async (batchId: string) => {
    try {
      await apiClient(`/batches/${batchId}`, { method: 'PUT', body: { status: 'archived' } });
      setArchiveConfirmId(null);
      await refreshBatches();
    } catch {
      alert('Failed to archive batch.');
    }
  };

  const handleCompare = async () => {
    if (compareIds.length < 2) return;
    setCompareLoading(true);
    try {
      const { data } = await apiClient<{ batches: Record<string, unknown>[] }>(
        `/batches/${compareIds[0]}/compare?ids=${compareIds.join(',')}`,
      );
      setCompareData(data.batches || []);
    } catch {
      alert('Failed to load comparison.');
    } finally {
      setCompareLoading(false);
    }
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  const batchCard = (b: typeof batches[0], isArchived = false) => (
    <div key={b.batchId} style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{b.name}</div>
          <div style={{ fontSize: '0.8rem', color: '#888' }}>{b.flockType} · {b.birdsStocked} birds · Started {b.startDate}</div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <input type="checkbox" checked={compareIds.includes(b.batchId)} onChange={() => toggleCompare(b.batchId)} aria-label={`Compare ${b.name}`} style={{ width: 20, height: 20 }} />
        </div>
      </div>

      {/* Inline archive confirmation */}
      {archiveConfirmId === b.batchId && (
        <div style={{ marginTop: 8, padding: '0.75rem', background: '#fff8e1', borderRadius: 8, border: '1px solid #ffe082' }}>
          <p style={{ margin: '0 0 8px', fontSize: '0.85rem', color: '#5d4037' }}>
            Archive this batch? It will be moved to archived and no longer appear in active metrics.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => handleArchive(b.batchId)}
              style={{ flex: 1, minHeight: 40, borderRadius: 8, border: 'none', background: '#ff9800', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '0.85rem' }}
            >
              Yes, archive
            </button>
            <button
              onClick={() => setArchiveConfirmId(null)}
              style={{ flex: 1, minHeight: 40, borderRadius: 8, border: '1px solid #ccc', background: '#fff', color: '#555', cursor: 'pointer', fontSize: '0.85rem' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        {!isArchived && (
          <>
            <button onClick={() => { setActiveBatch(b); navigate('/dashboard'); }} style={{ flex: 1, minHeight: 44, borderRadius: 8, border: '1px solid #2196f3', background: '#fff', color: '#2196f3', cursor: 'pointer', fontSize: '0.85rem' }}>
              View Dashboard
            </button>
            {role === 'owner' && archiveConfirmId !== b.batchId && (
              <button onClick={() => setArchiveConfirmId(b.batchId)} style={{ minHeight: 44, padding: '0 0.75rem', borderRadius: 8, border: '1px solid #ff9800', background: '#fff', color: '#ff9800', cursor: 'pointer', fontSize: '0.85rem' }}>
                Archive
              </button>
            )}
          </>
        )}
        {isArchived && (
          <button onClick={() => { navigate(`/reports`); }} style={{ flex: 1, minHeight: 44, borderRadius: 8, border: '1px solid #888', background: '#fff', color: '#888', cursor: 'pointer', fontSize: '0.85rem' }}>
            View Report
          </button>
        )}
      </div>
    </div>
  );

  const inputStyle: React.CSSProperties = { width: '100%', minHeight: 44, padding: '0.5rem', borderRadius: 8, border: '1px solid #ccc', fontSize: '1rem', boxSizing: 'border-box' };

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 0.75rem' }}>🐣 Batches</h1>

      {success && <div style={{ color: '#4caf50', marginBottom: 8, fontSize: '0.9rem' }}>✅ {success}</div>}
      {error && <div style={{ color: '#d32f2f', marginBottom: 8, fontSize: '0.9rem' }}>{error}</div>}

      {role === 'owner' && (
        <button onClick={() => setShowNew(!showNew)} style={{ width: '100%', minHeight: 44, marginBottom: '0.75rem', borderRadius: 8, border: 'none', background: '#4caf50', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '1rem' }}>
          {showNew ? 'Cancel' : '+ New Batch'}
        </button>
      )}

      {showNew && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.75rem' }}>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Flock Type
            <select value={form.flockType} onChange={(e) => setForm({ ...form, flockType: e.target.value as 'broiler' | 'layer' })} style={inputStyle}>
              <option value="broiler">Broiler</option>
              <option value="layer">Layer</option>
            </select>
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Name (optional)
            <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Batch 002 — Mar 2026" style={inputStyle} />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Birds Stocked
            <input type="number" inputMode="numeric" value={form.birdsStocked} onChange={(e) => setForm({ ...form, birdsStocked: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Start Date
            <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Initial Investment ($)
            <input type="number" inputMode="decimal" value={form.initialInvestment} onChange={(e) => setForm({ ...form, initialInvestment: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Chick Cost ($)
            <input type="number" inputMode="decimal" value={form.chickCost} onChange={(e) => setForm({ ...form, chickCost: e.target.value })} style={inputStyle} />
          </label>
          {form.flockType === 'broiler' && (
            <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
              Target Market Weight (kg)
              <input type="number" inputMode="decimal" value={form.targetMarketWeight} onChange={(e) => setForm({ ...form, targetMarketWeight: e.target.value })} style={inputStyle} />
            </label>
          )}
          {form.flockType === 'layer' && (
            <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
              Expected Laying Age (days)
              <input type="number" inputMode="numeric" value={form.expectedLayingAge} onChange={(e) => setForm({ ...form, expectedLayingAge: e.target.value })} style={inputStyle} />
            </label>
          )}
          <button onClick={handleCreate} disabled={saving || !form.birdsStocked} style={{ width: '100%', minHeight: 44, borderRadius: 8, border: 'none', background: '#2196f3', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '1rem', opacity: saving ? 0.6 : 1 }}>
            {saving ? 'Creating…' : 'Create Batch'}
          </button>
        </div>
      )}

      {compareIds.length >= 2 && (
        <button onClick={handleCompare} disabled={compareLoading} style={{ width: '100%', minHeight: 44, marginBottom: '0.75rem', borderRadius: 8, border: '1px solid #2196f3', background: '#e3f2fd', color: '#2196f3', fontWeight: 600, cursor: 'pointer', fontSize: '0.95rem' }}>
          {compareLoading ? 'Loading…' : `Compare ${compareIds.length} Batches`}
        </button>
      )}

      {compareData && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.75rem', overflowX: 'auto' }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Batch Comparison</div>
          <table style={{ width: '100%', fontSize: '0.8rem', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: 4 }}>Metric</th>
                {compareData.map((b: Record<string, unknown>, i: number) => (
                  <th key={i} style={{ textAlign: 'right', padding: 4 }}>{(b as { name?: string }).name || `Batch ${i + 1}`}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compareData.length > 0 && Object.keys((compareData[0] as { core?: Record<string, number> }).core || {}).map((key) => (
                <tr key={key}>
                  <td style={{ padding: 4, textTransform: 'capitalize' }}>{key.replace(/([A-Z])/g, ' $1')}</td>
                  {compareData.map((b: Record<string, unknown>, i: number) => (
                    <td key={i} style={{ textAlign: 'right', padding: 4 }}>
                      {typeof ((b as { core?: Record<string, number> }).core || {})[key] === 'number'
                        ? ((b as { core?: Record<string, number> }).core || {})[key]?.toFixed(2)
                        : 'N/A'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <button onClick={() => setCompareData(null)} style={{ marginTop: 8, minHeight: 44, width: '100%', borderRadius: 8, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontSize: '0.85rem' }}>
            Close Comparison
          </button>
        </div>
      )}

      <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>Active Batches</div>
      {activeBatches.length === 0 && <div style={{ color: '#888', fontSize: '0.85rem' }}>No active batches.</div>}
      {activeBatches.map((b) => batchCard(b))}

      <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>Archived Batches</div>
      {archivedBatches.length === 0 && <div style={{ color: '#888', fontSize: '0.85rem' }}>No archived batches.</div>}
      {archivedBatches.map((b) => batchCard(b, true))}
    </div>
  );
}
