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

const fieldGroup: React.CSSProperties = { marginBottom: 12 };

interface MortalityDetailFormProps {
  initialDate?: string;
}

export default function MortalityDetailForm({ initialDate }: MortalityDetailFormProps) {
  const { activeBatch } = useBatch();
  const [date, setDate] = useState(initialDate || toYMD(new Date()));
  const [numberDead, setNumberDead] = useState('');
  const [suspectedCause, setSuspectedCause] = useState('unknown');
  const [actionTaken, setActionTaken] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    const num = parseInt(numberDead, 10);
    if (numberDead === '' || isNaN(num) || num <= 0) {
      errs.numberDead = 'Number dead must be a positive integer';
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
      await apiClient(`/batches/${activeBatch.batchId}/mortality`, {
        method: 'POST',
        body: {
          date,
          numberDead: parseInt(numberDead, 10),
          suspectedCause,
          actionTaken: actionTaken || null,
          notes: notes || null,
        },
      });
      setSuccessMsg('Mortality detail saved!');
      setNumberDead('');
      setActionTaken('');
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
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>☠️ Mortality Detail</h2>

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
          <label htmlFor="mort-date" style={labelStyle}>Date</label>
          <input id="mort-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="mort-count" style={labelStyle}>Number dead</label>
          <input id="mort-count" type="number" inputMode="numeric" min="1" step="1" value={numberDead} onChange={(e) => setNumberDead(e.target.value)} placeholder="e.g. 3" style={inputStyle} aria-invalid={!!validationErrors.numberDead} />
          {validationErrors.numberDead && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.numberDead}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="mort-cause" style={labelStyle}>Suspected cause</label>
          <select id="mort-cause" value={suspectedCause} onChange={(e) => setSuspectedCause(e.target.value)} style={inputStyle}>
            <option value="disease">Disease</option>
            <option value="heat_stress">Heat Stress</option>
            <option value="cold_stress">Cold Stress</option>
            <option value="predator">Predator</option>
            <option value="trampling">Trampling</option>
            <option value="unknown">Unknown</option>
            <option value="other">Other</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="mort-action" style={labelStyle}>Action taken (optional)</label>
          <input id="mort-action" type="text" value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} placeholder="e.g. Isolated sick birds" style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="mort-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="mort-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Mortality Detail'}
        </button>
      </div>
    </div>
  );
}
