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

export default function ExpenseForm() {
  const { activeBatch } = useBatch();
  const [date, setDate] = useState(toYMD(new Date()));
  const [category, setCategory] = useState('labor');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    const amt = parseFloat(amount);
    if (amount === '' || isNaN(amt) || amt <= 0) {
      errs.amount = 'Amount must be a positive number';
    }
    if (category === 'other' && !description.trim()) {
      errs.description = 'Description is required when category is "other"';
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
      await apiClient(`/batches/${activeBatch.batchId}/expenses`, {
        method: 'POST',
        body: {
          date,
          category,
          description: description || null,
          amount: parseFloat(amount),
          notes: notes || null,
        },
      });
      setSuccessMsg('Expense saved!');
      setDescription('');
      setAmount('');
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
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>💰 Expense</h2>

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
          <label htmlFor="ex-date" style={labelStyle}>Date</label>
          <input id="ex-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="ex-category" style={labelStyle}>Category</label>
          <select id="ex-category" value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}>
            <option value="labor">Labor</option>
            <option value="medication">Medication</option>
            <option value="utilities">Utilities</option>
            <option value="transport">Transport</option>
            <option value="equipment">Equipment</option>
            <option value="other">Other</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="ex-desc" style={labelStyle}>
            Description{category === 'other' ? ' (required)' : ' (optional)'}
          </label>
          <input id="ex-desc" type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What was this expense for?" style={inputStyle} aria-invalid={!!validationErrors.description} />
          {validationErrors.description && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.description}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="ex-amount" style={labelStyle}>Amount (USD)</label>
          <input id="ex-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 25.00" style={inputStyle} aria-invalid={!!validationErrors.amount} />
          {validationErrors.amount && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.amount}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="ex-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="ex-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Expense'}
        </button>
      </div>
    </div>
  );
}
