import { useState, useEffect, useCallback } from 'react';
import { useHouse } from '../contexts/HouseContext';
import { apiClient } from '../api/client';

interface BirdAddition {
  recordId: string;
  date: string;
  quantity: number;
  costPerBird: number;
  totalCost: number;
  supplier: string | null;
  ageAtPlacementWeeks: number;
  notes: string | null;
  createdAt: string;
}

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

export default function BirdAdditionPage() {
  const { houses, activeHouse, setActiveHouse, loading: housesLoading } = useHouse();
  const activeHouses = houses.filter((h) => h.status === 'active');

  const [date, setDate] = useState(toYMD(new Date()));
  const [quantity, setQuantity] = useState('');
  const [costPerBird, setCostPerBird] = useState('');
  const [supplier, setSupplier] = useState('');
  const [ageAtPlacementWeeks, setAge] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [additions, setAdditions] = useState<BirdAddition[]>([]);

  const qty = parseInt(quantity, 10) || 0;
  const cpb = parseFloat(costPerBird) || 0;
  const totalCost = qty > 0 && cpb >= 0 ? qty * cpb : 0;

  const loadAdditions = useCallback(async () => {
    if (!activeHouse) { setAdditions([]); return; }
    try {
      const { data } = await apiClient<{ additions: BirdAddition[] }>(
        `/houses/${activeHouse.houseId}/bird-additions`,
      );
      setAdditions(data.additions || []);
    } catch {
      setAdditions([]);
    }
  }, [activeHouse]);

  useEffect(() => { loadAdditions(); }, [loadAdditions]);

  const handleSave = async () => {
    if (!activeHouse) return;
    if (qty <= 0) { setError('Quantity must be positive'); return; }
    if (cpb < 0) { setError('Cost per bird must be non-negative'); return; }
    const age = parseInt(ageAtPlacementWeeks, 10);
    if (isNaN(age) || age < 0) { setError('Age at placement must be non-negative'); return; }

    setSaving(true);
    setError('');
    setSuccess('');

    try {
      await apiClient(`/houses/${activeHouse.houseId}/bird-additions`, {
        method: 'POST',
        body: {
          date,
          quantity: qty,
          costPerBird: cpb,
          totalCost,
          supplier: supplier || null,
          ageAtPlacementWeeks: age,
          notes: notes || null,
        },
      });
      setSuccess('Bird addition saved!');
      setQuantity('');
      setCostPerBird('');
      setSupplier('');
      setAge('');
      setNotes('');
      setTimeout(() => setSuccess(''), 3000);
      await loadAdditions();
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
        <h2>➕ Add Birds to House</h2>
        <p style={{ color: '#666' }}>No active houses. Create a house first.</p>
      </div>
    );
  }

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 0.75rem' }}>➕ Add Birds to House</h1>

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
          <label htmlFor="ba-house" style={labelStyle}>House</label>
          <select
            id="ba-house"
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
        <label htmlFor="ba-date" style={labelStyle}>Date</label>
        <input id="ba-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="ba-qty" style={labelStyle}>Quantity</label>
        <input id="ba-qty" type="number" inputMode="numeric" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 50" style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="ba-cpb" style={labelStyle}>Cost per bird (USD)</label>
        <input id="ba-cpb" type="number" inputMode="decimal" min="0" step="0.01" value={costPerBird} onChange={(e) => setCostPerBird(e.target.value)} placeholder="e.g. 8.00" style={inputStyle} />
      </div>

      <div style={{ ...fieldGroup, padding: '10px 12px', background: '#e8f5e9', borderRadius: 8 }}>
        <span style={{ fontWeight: 600, color: '#2e7d32' }}>Total Cost: ${totalCost.toFixed(2)}</span>
      </div>

      <div style={fieldGroup}>
        <label htmlFor="ba-age" style={labelStyle}>Age at placement (weeks)</label>
        <input id="ba-age" type="number" inputMode="numeric" min="0" value={ageAtPlacementWeeks} onChange={(e) => setAge(e.target.value)} placeholder="0 for day-olds, 18 for point-of-lay" style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="ba-supplier" style={labelStyle}>Supplier (optional)</label>
        <input id="ba-supplier" type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier name" style={inputStyle} />
      </div>

      <div style={fieldGroup}>
        <label htmlFor="ba-notes" style={labelStyle}>Notes (optional)</label>
        <textarea id="ba-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
      </div>

      <button
        onClick={handleSave}
        disabled={saving || !quantity || !costPerBird || !ageAtPlacementWeeks}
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
          marginBottom: 16,
        }}
      >
        {saving ? 'Saving…' : 'Save Bird Addition'}
      </button>

      <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>
        Recent Additions for {activeHouse?.name}
      </div>
      {additions.length === 0 && <div style={{ color: '#888', fontSize: '0.85rem' }}>No additions yet.</div>}
      {additions.slice(0, 10).map((a) => (
        <div key={a.recordId} style={{ background: '#fff', borderRadius: 8, padding: 10, boxShadow: '0 1px 2px rgba(0,0,0,0.06)', marginBottom: 6, fontSize: '0.85rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 600 }}>{a.date}</span>
            <span>{a.quantity} birds @ ${a.costPerBird.toFixed(2)}</span>
          </div>
          <div style={{ color: '#666', fontSize: '0.8rem' }}>
            {a.ageAtPlacementWeeks}w at placement · Total ${a.totalCost.toFixed(2)}
            {a.supplier ? ` · ${a.supplier}` : ''}
          </div>
        </div>
      ))}
    </div>
  );
}
