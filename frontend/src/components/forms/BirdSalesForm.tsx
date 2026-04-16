import { useState } from 'react';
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

const fieldGroup: React.CSSProperties = {
  marginBottom: 12,
};

export default function BirdSalesForm() {
  const { activeBatch } = useBatch();
  const [date, setDate] = useState(toYMD(new Date()));
  const [buyerName, setBuyerName] = useState('');
  const [quantitySold, setQuantitySold] = useState('');
  const [pricePerBird, setPricePerBird] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const qty = parseInt(quantitySold, 10) || 0;
  const price = parseFloat(pricePerBird) || 0;
  const totalRevenue = qty > 0 && price > 0 ? qty * price : 0;

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (quantitySold === '' || isNaN(qty) || qty <= 0) {
      errs.quantitySold = 'Quantity must be a positive integer';
    }
    if (pricePerBird === '' || isNaN(price) || price <= 0) {
      errs.pricePerBird = 'Price per bird must be a positive number';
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
    setWarning('');

    try {
      const { data } = await apiClient<{ warning?: string | null }>(`/batches/${activeBatch.batchId}/bird-sales`, {
        method: 'POST',
        body: {
          date,
          buyerName: buyerName || 'Unknown',
          quantitySold: parseInt(quantitySold, 10),
          pricePerBird: parseFloat(pricePerBird),
          paymentMethod,
          notes: notes || null,
        },
      });
      if (data.warning) {
        setWarning(data.warning);
      }
      setSuccessMsg('Bird sale saved!');
      setBuyerName('');
      setQuantitySold('');
      setPricePerBird('');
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
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>🐔 Bird Sales</h2>

        {successMsg && (
          <div role="alert" style={{ padding: '10px 14px', background: '#c8e6c9', color: '#2e7d32', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            ✅ {successMsg}
          </div>
        )}
        {warning && (
          <div role="alert" style={{ padding: '10px 14px', background: '#fff3e0', color: '#e65100', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            ⚠️ {warning}
          </div>
        )}
        {error && (
          <div role="alert" style={{ padding: '10px 14px', background: '#ffcdd2', color: '#c62828', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            {error}
          </div>
        )}

        <div style={fieldGroup}>
          <label htmlFor="bs-date" style={labelStyle}>Date</label>
          <input id="bs-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="bs-buyer" style={labelStyle}>Buyer name</label>
          <input id="bs-buyer" type="text" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} placeholder="Buyer name" style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="bs-qty" style={labelStyle}>Quantity sold</label>
          <input id="bs-qty" type="number" inputMode="numeric" min="1" step="1" value={quantitySold} onChange={(e) => setQuantitySold(e.target.value)} placeholder="e.g. 50" style={inputStyle} aria-invalid={!!validationErrors.quantitySold} />
          {validationErrors.quantitySold && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.quantitySold}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="bs-price" style={labelStyle}>Price per bird (USD)</label>
          <input id="bs-price" type="number" inputMode="decimal" min="0" step="0.01" value={pricePerBird} onChange={(e) => setPricePerBird(e.target.value)} placeholder="e.g. 5.00" style={inputStyle} aria-invalid={!!validationErrors.pricePerBird} />
          {validationErrors.pricePerBird && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.pricePerBird}</span>}
        </div>

        {/* Auto-calculated total */}
        <div style={{ ...fieldGroup, padding: '10px 12px', background: '#e8f5e9', borderRadius: 8 }}>
          <span style={{ fontWeight: 600, color: '#2e7d32' }}>Total Revenue: ${totalRevenue.toFixed(2)}</span>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="bs-payment" style={labelStyle}>Payment method</label>
          <select id="bs-payment" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} style={inputStyle}>
            <option value="cash">Cash</option>
            <option value="mobile_money">Mobile Money</option>
            <option value="bank_transfer">Bank Transfer</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="bs-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="bs-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Bird Sale'}
        </button>
      </div>
    </div>
  );
}
