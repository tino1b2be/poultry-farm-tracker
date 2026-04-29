import { useState } from 'react';
import { useBatch } from '../../contexts/BatchContext';
import { useHouse } from '../../contexts/HouseContext';
import { apiClient } from '../../api/client';

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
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

const fieldGroup: React.CSSProperties = {
  marginBottom: 12,
};

export default function FeedPurchaseForm() {
  const { activeBatch } = useBatch();
  const { houses, activeHouse, setActiveHouse } = useHouse();
  const activeHouses = houses.filter((h) => h.status === 'active');

  // Context: 'batch' or 'house'
  const [context, setContext] = useState<'batch' | 'house'>('batch');
  const [date, setDate] = useState(toYMD(new Date()));
  const [feedType, setFeedType] = useState('');
  const [quantityKg, setQuantityKg] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [supplier, setSupplier] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const qty = parseFloat(quantityKg) || 0;
  const price = parseFloat(unitPrice) || 0;
  const totalCost = qty > 0 && price > 0 ? qty * price : 0;

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (quantityKg === '' || isNaN(qty) || qty <= 0) {
      errs.quantityKg = 'Quantity must be a positive number';
    }
    if (unitPrice === '' || isNaN(price) || price <= 0) {
      errs.unitPrice = 'Unit price must be a positive number';
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (context === 'batch' && !activeBatch) return;
    if (context === 'house' && !activeHouse) return;
    if (!validate()) return;

    setSaving(true);
    setError('');
    setSuccessMsg('');

    const body = {
      date,
      feedType: feedType || null,
      quantityKg: parseFloat(quantityKg),
      unitPrice: parseFloat(unitPrice),
      supplier: supplier || null,
      notes: notes || null,
    };

    try {
      const endpoint = context === 'house'
        ? `/houses/${activeHouse!.houseId}/feed`
        : `/batches/${activeBatch!.batchId}/feed`;
      await apiClient(endpoint, { method: 'POST', body });
      setSuccessMsg('Feed purchase saved!');
      setFeedType('');
      setQuantityKg('');
      setUnitPrice('');
      setSupplier('');
      setNotes('');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || 'Failed to save';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const noBatchOrHouse = context === 'batch' ? !activeBatch : !activeHouse;
  if (noBatchOrHouse && context === 'batch') {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <p style={{ color: '#666', fontSize: '1rem' }}>No active batch. Please create a batch first.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 120px)', maxHeight: 'calc(100vh - 120px)' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>🌾 Feed Purchase</h2>

        {/* Context selector: batch vs house */}
        <div style={{ display: 'flex', background: '#f0f0f0', borderRadius: 10, padding: 3, marginBottom: 12 }}>
          <button onClick={() => setContext('batch')} style={{ flex: 1, minHeight: 36, border: 'none', borderRadius: 8, background: context === 'batch' ? '#fff' : 'transparent', fontWeight: context === 'batch' ? 600 : 400, cursor: 'pointer', fontSize: '0.85rem', boxShadow: context === 'batch' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
            🐔 Broiler Batch
          </button>
          <button onClick={() => setContext('house')} style={{ flex: 1, minHeight: 36, border: 'none', borderRadius: 8, background: context === 'house' ? '#fff' : 'transparent', fontWeight: context === 'house' ? 600 : 400, cursor: 'pointer', fontSize: '0.85rem', boxShadow: context === 'house' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
            🥚 Layer House
          </button>
        </div>
        {context === 'house' && activeHouses.length > 1 && (
          <div style={fieldGroup}>
            <label htmlFor="fp-house" style={labelStyle}>House</label>
            <select id="fp-house" value={activeHouse?.houseId ?? ''} onChange={(e) => { const h = activeHouses.find((x) => x.houseId === e.target.value); if (h) setActiveHouse(h); }} style={inputStyle}>
              {activeHouses.map((h) => <option key={h.houseId} value={h.houseId}>{h.name}{h.isDefault ? ' (default)' : ''}</option>)}
            </select>
          </div>
        )}

        {successMsg && (
          <div role="alert" style={{ padding: '10px 14px', background: '#c8e6c9', color: '#2e7d32', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            ✅ {successMsg}
          </div>
        )}
        {error && (
          <div role="alert" style={{ padding: '10px 14px', background: '#ffcdd2', color: '#c62828', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            {error}
          </div>
        )}

        <div style={fieldGroup}>
          <label htmlFor="fp-date" style={labelStyle}>Date</label>
          <input id="fp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="fp-feedType" style={labelStyle}>Feed type</label>
          <input id="fp-feedType" type="text" value={feedType} onChange={(e) => setFeedType(e.target.value)} placeholder="e.g. Starter, Grower" style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="fp-qty" style={labelStyle}>Quantity (kg)</label>
          <input id="fp-qty" type="number" inputMode="decimal" min="0" step="0.1" value={quantityKg} onChange={(e) => setQuantityKg(e.target.value)} placeholder="e.g. 50" style={inputStyle} aria-invalid={!!validationErrors.quantityKg} />
          {validationErrors.quantityKg && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.quantityKg}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="fp-price" style={labelStyle}>Unit price (USD/kg)</label>
          <input id="fp-price" type="number" inputMode="decimal" min="0" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} placeholder="e.g. 0.45" style={inputStyle} aria-invalid={!!validationErrors.unitPrice} />
          {validationErrors.unitPrice && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.unitPrice}</span>}
        </div>

        {/* Auto-calculated total */}
        <div style={{ ...fieldGroup, padding: '10px 12px', background: '#e3f2fd', borderRadius: 8 }}>
          <span style={{ fontWeight: 600, color: '#1565c0' }}>Total Cost: ${totalCost.toFixed(2)}</span>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="fp-supplier" style={labelStyle}>Supplier (optional)</label>
          <input id="fp-supplier" type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier name" style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="fp-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="fp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Feed Purchase'}
        </button>
      </div>
    </div>
  );
}
