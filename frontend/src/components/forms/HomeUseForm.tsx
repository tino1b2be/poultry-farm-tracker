import { useState, useEffect, useCallback } from 'react';
import { useBatch } from '../../contexts/BatchContext';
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

const fieldGroup: React.CSSProperties = { marginBottom: 12 };

export default function HomeUseForm() {
  const { activeBatch } = useBatch();
  const [date, setDate] = useState(toYMD(new Date()));
  const [type, setType] = useState<'bird' | 'eggs'>('bird');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('family_meal');
  const [estimatedPrice, setEstimatedPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [hasPriorSales, setHasPriorSales] = useState(true);
  const [checkingSales, setCheckingSales] = useState(false);

  // Check if there are prior sales to determine if estimatedPrice is needed
  const checkPriorSales = useCallback(async () => {
    if (!activeBatch) return;
    setCheckingSales(true);
    try {
      if (type === 'bird') {
        const { data } = await apiClient<{ sales: unknown[] }>(
          `/batches/${activeBatch.batchId}/bird-sales`,
        );
        setHasPriorSales((data.sales || []).length > 0);
      } else {
        const { data } = await apiClient<{ sales: unknown[] }>(
          `/batches/${activeBatch.batchId}/egg-sales`,
        );
        setHasPriorSales((data.sales || []).length > 0);
      }
    } catch {
      // Assume no prior sales on error — show the field
      setHasPriorSales(false);
    } finally {
      setCheckingSales(false);
    }
  }, [activeBatch, type]);

  useEffect(() => { checkPriorSales(); }, [checkPriorSales]);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    const qty = parseFloat(quantity);
    if (quantity === '' || isNaN(qty) || qty <= 0) {
      errs.quantity = 'Quantity must be a positive number';
    }
    if (!hasPriorSales) {
      const ep = parseFloat(estimatedPrice);
      if (estimatedPrice === '' || isNaN(ep) || ep <= 0) {
        errs.estimatedPrice = 'Estimated price is required (no prior sales found)';
      }
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!activeBatch) return;
    if (!validate()) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const body: Record<string, unknown> = {
        date,
        type,
        quantity: parseFloat(quantity),
        reason,
        notes: notes || null,
      };
      if (!hasPriorSales && estimatedPrice) {
        body.estimatedPrice = parseFloat(estimatedPrice);
      }
      await apiClient(`/batches/${activeBatch.batchId}/home-use`, {
        method: 'POST',
        body,
      });
      setSuccessMsg('Home use recorded!');
      setQuantity('');
      setEstimatedPrice('');
      setNotes('');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || 'Failed to save';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  if (!activeBatch) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <p style={{ color: '#666', fontSize: '1rem' }}>No active batch. Please create a batch first.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 120px)', maxHeight: 'calc(100vh - 120px)' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>🏠 Home Use</h2>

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
          <label htmlFor="hu-date" style={labelStyle}>Date</label>
          <input id="hu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="hu-type" style={labelStyle}>Type</label>
          <select id="hu-type" value={type} onChange={(e) => setType(e.target.value as 'bird' | 'eggs')} style={inputStyle}>
            <option value="bird">Bird</option>
            <option value="eggs">Eggs</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="hu-qty" style={labelStyle}>Quantity</label>
          <input id="hu-qty" type="number" inputMode="numeric" min="1" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder={type === 'bird' ? 'Number of birds' : 'Number of eggs/crates'} style={inputStyle} aria-invalid={!!validationErrors.quantity} />
          {validationErrors.quantity && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.quantity}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="hu-reason" style={labelStyle}>Reason</label>
          <select id="hu-reason" value={reason} onChange={(e) => setReason(e.target.value)} style={inputStyle}>
            <option value="family_meal">Family Meal</option>
            <option value="gift">Gift</option>
            <option value="other">Other</option>
          </select>
        </div>

        {/* Show estimated price field when no prior sales exist */}
        {!hasPriorSales && !checkingSales && (
          <div style={fieldGroup}>
            <label htmlFor="hu-price" style={labelStyle}>
              Estimated market price (USD){' '}
              <span style={{ fontWeight: 400, color: '#888', fontSize: '0.8rem' }}>
                — no prior sales found
              </span>
            </label>
            <input id="hu-price" type="number" inputMode="decimal" min="0" step="0.01" value={estimatedPrice} onChange={(e) => setEstimatedPrice(e.target.value)} placeholder={type === 'bird' ? 'Price per bird' : 'Price per crate'} style={inputStyle} aria-invalid={!!validationErrors.estimatedPrice} />
            {validationErrors.estimatedPrice && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.estimatedPrice}</span>}
          </div>
        )}
        {checkingSales && (
          <p style={{ color: '#666', fontSize: '0.85rem', marginBottom: 12 }}>Checking prior sales…</p>
        )}

        <div style={fieldGroup}>
          <label htmlFor="hu-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="hu-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving || checkingSales} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Home Use'}
        </button>
      </div>
    </div>
  );
}
