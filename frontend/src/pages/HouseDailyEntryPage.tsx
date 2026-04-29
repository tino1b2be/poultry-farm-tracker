import { useState, useEffect, useCallback } from 'react';
import { useHouse } from '../contexts/HouseContext';
import { apiClient } from '../api/client';

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '12px',
  fontSize: '1rem',
  borderRadius: 8,
  border: '1px solid #ccc',
  boxSizing: 'border-box',
  minHeight: 44,
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: 4,
  fontWeight: 600,
  fontSize: '0.9rem',
  color: '#333',
};

const fieldGroup: React.CSSProperties = { marginBottom: 12 };

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface ExistingEntry {
  eggsCollected: number;
  eggsBroken: number;
  feedKg: number | null;
  waterL: number | null;
  mortalityCount: number;
  notes: string | null;
  liveBirdCountAtDate?: number;
  eggProductionRate?: number | null;
}

export default function HouseDailyEntryPage() {
  const { houses, activeHouse, setActiveHouse, loading: housesLoading } = useHouse();
  const activeHouses = houses.filter((h) => h.status === 'active');

  const [date, setDate] = useState(toYMD(new Date()));
  const [eggsCollected, setEggsCollected] = useState('');
  const [eggsBroken, setEggsBroken] = useState('0');
  const [feedKg, setFeedKg] = useState('');
  const [waterL, setWaterL] = useState('');
  const [mortalityCount, setMortalityCount] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [stats, setStats] = useState<{ live: number; rate: number | null } | null>(null);

  const loadEntry = useCallback(async () => {
    if (!activeHouse) return;
    setLoadingEntry(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await apiClient<ExistingEntry>(
        `/houses/${activeHouse.houseId}/daily/${date}`,
      );
      if (data) {
        setEggsCollected(String(data.eggsCollected ?? ''));
        setEggsBroken(String(data.eggsBroken ?? 0));
        setFeedKg(data.feedKg != null ? String(data.feedKg) : '');
        setWaterL(data.waterL != null ? String(data.waterL) : '');
        setMortalityCount(String(data.mortalityCount ?? 0));
        setNotes(data.notes ?? '');
        setStats({
          live: data.liveBirdCountAtDate ?? 0,
          rate: data.eggProductionRate ?? null,
        });
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 404) {
        setEggsCollected('');
        setEggsBroken('0');
        setFeedKg('');
        setWaterL('');
        setMortalityCount('0');
        setNotes('');
        setStats(null);
      }
    } finally {
      setLoadingEntry(false);
    }
  }, [activeHouse, date]);

  useEffect(() => { loadEntry(); }, [loadEntry]);

  const handleSave = async () => {
    if (!activeHouse) return;
    const eggs = parseInt(eggsCollected, 10);
    if (isNaN(eggs) || eggs < 0) { setError('Eggs collected must be non-negative'); return; }

    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const { data } = await apiClient<ExistingEntry>(
        `/houses/${activeHouse.houseId}/daily`,
        {
          method: 'POST',
          body: {
            date,
            eggsCollected: eggs,
            eggsBroken: parseInt(eggsBroken, 10) || 0,
            feedKg: feedKg ? parseFloat(feedKg) : null,
            waterL: waterL ? parseFloat(waterL) : null,
            mortalityCount: parseInt(mortalityCount, 10) || 0,
            notes: notes || null,
          },
        },
      );
      setSuccess('Entry saved!');
      setStats({
        live: data.liveBirdCountAtDate ?? 0,
        rate: data.eggProductionRate ?? null,
      });
      setTimeout(() => setSuccess(''), 3000);
    } catch (err: unknown) {
      setError((err as { message?: string })?.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  if (housesLoading) {
    return <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#666' }}>Loading houses…</div>;
  }

  if (activeHouses.length === 0) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <h2>📅 House Daily Log</h2>
        <p style={{ color: '#666' }}>No active houses. Create a house first.</p>
      </div>
    );
  }

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 0.75rem' }}>📅 House Daily Log</h1>

      {success && (
        <div role="alert" style={{ padding: '10px 14px', background: '#c8e6c9', color: '#2e7d32', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
          ✅ {success}
        </div>
      )}
      {error && (
        <div role="alert" style={{ padding: '10px 14px', background: '#ffcdd2', color: '#c62828', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
          {error}
        </div>
      )}

      {activeHouses.length > 1 && (
        <div style={fieldGroup}>
          <label htmlFor="hd-house" style={labelStyle}>House</label>
          <select
            id="hd-house"
            value={activeHouse?.houseId ?? ''}
            onChange={(e) => {
              const h = activeHouses.find((x) => x.houseId === e.target.value);
              if (h) setActiveHouse(h);
            }}
            style={inputStyle}
          >
            {activeHouses.map((h) => (
              <option key={h.houseId} value={h.houseId}>
                {h.name}{h.isDefault ? ' (default)' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      <div style={fieldGroup}>
        <label htmlFor="hd-date" style={labelStyle}>Date</label>
        <input id="hd-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
      </div>

      {loadingEntry && <p style={{ textAlign: 'center', color: '#666', fontSize: '0.9rem' }}>Loading…</p>}

      <div style={fieldGroup}>
        <label htmlFor="hd-eggs" style={labelStyle}>Eggs collected</label>
        <input id="hd-eggs" type="number" inputMode="numeric" min="0" value={eggsCollected} onChange={(e) => setEggsCollected(e.target.value)} placeholder="e.g. 120" style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="hd-broken" style={labelStyle}>Eggs broken (optional)</label>
        <input id="hd-broken" type="number" inputMode="numeric" min="0" value={eggsBroken} onChange={(e) => setEggsBroken(e.target.value)} style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="hd-mort" style={labelStyle}>Mortality</label>
        <input id="hd-mort" type="number" inputMode="numeric" min="0" value={mortalityCount} onChange={(e) => setMortalityCount(e.target.value)} style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="hd-feed" style={labelStyle}>Feed (kg) — optional</label>
        <input id="hd-feed" type="number" inputMode="decimal" min="0" step="0.1" value={feedKg} onChange={(e) => setFeedKg(e.target.value)} style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="hd-water" style={labelStyle}>Water (L) — optional</label>
        <input id="hd-water" type="number" inputMode="decimal" min="0" step="0.1" value={waterL} onChange={(e) => setWaterL(e.target.value)} style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="hd-notes" style={labelStyle}>Notes (optional)</label>
        <textarea id="hd-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
      </div>

      {stats && (
        <div style={{ padding: '10px 12px', background: '#e3f2fd', borderRadius: 8, marginBottom: 12, fontSize: '0.9rem' }}>
          <div><strong>Live birds on {date}:</strong> {stats.live}</div>
          {stats.rate !== null && (
            <div><strong>Egg production rate:</strong> {stats.rate.toFixed(1)}%</div>
          )}
        </div>
      )}

      <button
        onClick={handleSave}
        disabled={saving || loadingEntry || !eggsCollected}
        style={{
          width: '100%',
          padding: '14px',
          fontSize: '1.1rem',
          fontWeight: 700,
          borderRadius: 10,
          border: 'none',
          background: saving ? '#a5d6a7' : '#2e7d32',
          color: '#fff',
          cursor: saving ? 'not-allowed' : 'pointer',
          minHeight: 48,
        }}
      >
        {saving ? 'Saving…' : 'Save Entry'}
      </button>
    </div>
  );
}
