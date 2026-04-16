import { useState, useEffect, useCallback } from 'react';
import { useBatch } from '../../contexts/BatchContext';
import { apiClient } from '../../api/client';

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function calcBirdAge(startDate: string, selectedDate: string): number {
  const start = new Date(startDate + 'T00:00:00');
  const sel = new Date(selectedDate + 'T00:00:00');
  const diffMs = sel.getTime() - start.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

interface VaccinationRecord {
  recordId: string;
  date: string;
  vaccineName: string;
  method: string;
  dosage: string;
  birdAge: number;
  notes: string | null;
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

export default function VaccinationForm() {
  const { activeBatch } = useBatch();
  const [date, setDate] = useState(toYMD(new Date()));
  const [vaccineName, setVaccineName] = useState('');
  const [method, setMethod] = useState('oral');
  const [dosage, setDosage] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [records, setRecords] = useState<VaccinationRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);

  const birdAge = activeBatch ? calcBirdAge(activeBatch.startDate, date) : null;

  const fetchRecords = useCallback(async () => {
    if (!activeBatch) return;
    setLoadingRecords(true);
    try {
      const { data } = await apiClient<{ vaccinations: VaccinationRecord[] }>(
        `/batches/${activeBatch.batchId}/vaccinations`,
      );
      const list = data.vaccinations || [];
      list.sort((a, b) => b.date.localeCompare(a.date));
      setRecords(list);
    } catch {
      // silent
    } finally {
      setLoadingRecords(false);
    }
  }, [activeBatch]);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!vaccineName.trim()) errs.vaccineName = 'Vaccine name is required';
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
      await apiClient(`/batches/${activeBatch.batchId}/vaccinations`, {
        method: 'POST',
        body: {
          date,
          vaccineName: vaccineName.trim(),
          method,
          dosage: dosage || null,
          notes: notes || null,
        },
      });
      setSuccessMsg('Vaccination recorded!');
      setVaccineName('');
      setDosage('');
      setNotes('');
      fetchRecords();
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
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>💉 Vaccination</h2>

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
          <label htmlFor="vac-date" style={labelStyle}>Date</label>
          <input id="vac-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        {/* Bird age display */}
        <div style={{ ...fieldGroup, padding: '8px 12px', background: '#e8f5e9', borderRadius: 8 }}>
          <span style={{ fontWeight: 600, color: '#1b5e20' }}>
            🐣 Bird Age: Day {birdAge != null && birdAge > 0 ? birdAge : '—'}
          </span>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="vac-name" style={labelStyle}>Vaccine name</label>
          <input id="vac-name" type="text" value={vaccineName} onChange={(e) => setVaccineName(e.target.value)} placeholder="e.g. Newcastle Disease" style={inputStyle} aria-invalid={!!validationErrors.vaccineName} />
          {validationErrors.vaccineName && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.vaccineName}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="vac-method" style={labelStyle}>Method</label>
          <select id="vac-method" value={method} onChange={(e) => setMethod(e.target.value)} style={inputStyle}>
            <option value="oral">Oral</option>
            <option value="injection">Injection</option>
            <option value="spray">Spray</option>
            <option value="eye_drop">Eye Drop</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="vac-dosage" style={labelStyle}>Dosage (optional)</label>
          <input id="vac-dosage" type="text" value={dosage} onChange={(e) => setDosage(e.target.value)} placeholder="e.g. 1ml per bird" style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="vac-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="vac-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>

        {/* Past vaccination records */}
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: '1rem', color: '#333', marginBottom: 8 }}>📋 Past Vaccinations</h3>
          {loadingRecords && <p style={{ color: '#666', fontSize: '0.9rem' }}>Loading records…</p>}
          {!loadingRecords && records.length === 0 && (
            <p style={{ color: '#999', fontSize: '0.9rem' }}>No vaccination records yet.</p>
          )}
          {records.map((r) => (
            <div key={r.recordId} style={{ padding: '8px 12px', background: '#f5f5f5', borderRadius: 8, marginBottom: 6, fontSize: '0.9rem' }}>
              <div style={{ fontWeight: 600 }}>{r.date} — {r.vaccineName}</div>
              <div style={{ color: '#666' }}>
                {r.method} · Day {r.birdAge}{r.dosage ? ` · ${r.dosage}` : ''}
              </div>
              {r.notes && <div style={{ color: '#888', fontStyle: 'italic' }}>{r.notes}</div>}
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Vaccination'}
        </button>
      </div>
    </div>
  );
}
