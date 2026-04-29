import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const API = import.meta.env.VITE_API_BASE_URL;

/* ── Shared styles ─────────────────────────────────────────── */
const container: React.CSSProperties = {
  maxWidth: 480,
  margin: '0 auto',
  padding: '1.5rem 1rem',
};
const heading: React.CSSProperties = { marginBottom: '0.25rem' };
const subtitle: React.CSSProperties = { color: '#666', fontSize: '0.9rem', marginBottom: '1.5rem' };
const label: React.CSSProperties = { display: 'block', marginBottom: 4, fontWeight: 600, fontSize: '0.9rem' };
const input: React.CSSProperties = {
  width: '100%',
  padding: '0.75rem',
  fontSize: '1rem',
  borderRadius: 8,
  border: '1px solid #ccc',
  boxSizing: 'border-box',
  minHeight: 44,
};
const fieldGap: React.CSSProperties = { marginBottom: '1rem' };
const btnPrimary: React.CSSProperties = {
  width: '100%',
  padding: '0.85rem',
  fontSize: '1.05rem',
  fontWeight: 600,
  borderRadius: 12,
  border: 'none',
  background: '#4CAF50',
  color: '#fff',
  cursor: 'pointer',
  minHeight: 48,
};
const btnSecondary: React.CSSProperties = {
  ...btnPrimary,
  background: '#fff',
  color: '#4CAF50',
  border: '2px solid #4CAF50',
};
const errorBox: React.CSSProperties = {
  background: '#fdecea',
  color: '#b71c1c',
  padding: '0.75rem',
  borderRadius: 8,
  marginBottom: '1rem',
  fontSize: '0.9rem',
};
const stepIndicator: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  gap: 8,
  marginBottom: '1.5rem',
};
const dot = (active: boolean): React.CSSProperties => ({
  width: 10,
  height: 10,
  borderRadius: '50%',
  background: active ? '#4CAF50' : '#ccc',
});

export default function FarmOnboardingWizard() {
  const navigate = useNavigate();
  const { getIdToken, setFarm } = useAuth();

  const [step, setStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  /* Step 1 — Farm details */
  const [farmName, setFarmName] = useState('');
  const [location, setLocation] = useState('');
  const [contact, setContact] = useState('');

  /* Step 2 — First batch */
  const [flockType, setFlockType] = useState<'broiler' | 'layer'>('broiler');
  const [batchName, setBatchName] = useState('');
  const [birdsStocked, setBirdsStocked] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [initialInvestment, setInitialInvestment] = useState('');
  const [chickCost, setChickCost] = useState('');
  const [targetMarketWeight, setTargetMarketWeight] = useState('');
  const [expectedLayingAge, setExpectedLayingAge] = useState('');
  const [currentDayOfBatch, setCurrentDayOfBatch] = useState('');

  const today = new Date().toISOString().slice(0, 10);
  const isPastStart = startDate < today;

  // Auto-calculate current day from start date
  const autoCurrentDay = isPastStart
    ? Math.floor((new Date(today).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1
    : 1;

  /* ── Step 1 submit ─────────────────────────────────────── */
  function handleStep1(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!farmName.trim()) { setError('Farm name is required.'); return; }
    setStep(2);
  }

  /* ── Step 2 submit — create farm + batch ────────────────── */
  async function handleStep2(e: FormEvent) {
    e.preventDefault();
    setError('');

    const birds = Number(birdsStocked);
    const invest = Number(initialInvestment);
    const chick = Number(chickCost);

    if (!birds || birds <= 0) { setError('Birds stocked must be a positive number.'); return; }
    if (invest < 0) { setError('Initial investment cannot be negative.'); return; }
    if (chick < 0) { setError('Chick cost cannot be negative.'); return; }

    if (flockType === 'broiler') {
      const tw = Number(targetMarketWeight);
      if (!tw || tw <= 0) { setError('Target market weight must be a positive number.'); return; }
    } else {
      const la = Number(expectedLayingAge);
      if (!la || la <= 0) { setError('Expected laying age must be a positive number.'); return; }
    }

    if (isPastStart && (!currentDayOfBatch || Number(currentDayOfBatch) < 1)) {
      // Use auto-calculated value if user hasn't overridden
      setCurrentDayOfBatch(String(autoCurrentDay));
    }

    setSubmitting(true);
    try {
      const token = await getIdToken();
      if (!token) { setError('Session expired. Please log in again.'); setSubmitting(false); return; }
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

      /* 1. Create farm */
      const farmRes = await fetch(`${API}/farms`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: farmName.trim(), location: location.trim(), contact: contact.trim() }),
      });
      if (!farmRes.ok) {
        const body = await farmRes.json().catch(() => ({}));
        throw new Error(body.message || 'Failed to create farm.');
      }
      const farmData = await farmRes.json();

      /* 2. Create first batch */
      const batchBody: Record<string, unknown> = {
        flockType,
        birdsStocked: birds,
        startDate,
        initialInvestment: invest,
        chickCost: chick,
        targetMarketWeight: flockType === 'broiler' ? Number(targetMarketWeight) : null,
        expectedLayingAge: flockType === 'layer' ? Number(expectedLayingAge) : null,
      };
      if (isPastStart && currentDayOfBatch) {
        batchBody.currentDayOfBatch = Number(currentDayOfBatch);
      }

      const batchRes = await fetch(`${API}/batches`, {
        method: 'POST',
        headers,
        body: JSON.stringify(batchBody),
      });
      if (!batchRes.ok) {
        const body = await batchRes.json().catch(() => ({}));
        throw new Error(body.message || 'Failed to create batch.');
      }

      /* 3. Update auth context and redirect */
      setFarm({ farmId: farmData.farmId, name: farmData.name, role: 'owner' });
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  }

  /* ── Render ─────────────────────────────────────────────── */
  return (
    <div style={container}>
      <h1 style={heading}>🏠 Set Up Your Farm</h1>
      <p style={subtitle}>Step {step} of 2 — {step === 1 ? 'Farm Details' : 'First Batch (optional)'}</p>

      <div style={stepIndicator}>
        <span style={dot(true)} />
        <span style={dot(step === 2)} />
      </div>

      {error && <div style={errorBox}>{error}</div>}

      {/* ── STEP 1 ──────────────────────────────────────── */}
      {step === 1 && (
        <form onSubmit={handleStep1}>
          <div style={fieldGap}>
            <label style={label} htmlFor="farmName">Farm Name *</label>
            <input id="farmName" style={input} value={farmName} onChange={e => setFarmName(e.target.value)} placeholder="e.g. Sunrise Poultry" />
          </div>
          <div style={fieldGap}>
            <label style={label} htmlFor="location">Location</label>
            <input id="location" style={input} value={location} onChange={e => setLocation(e.target.value)} placeholder="e.g. Mutare, Zimbabwe" />
          </div>
          <div style={fieldGap}>
            <label style={label} htmlFor="contact">Contact</label>
            <input id="contact" style={input} value={contact} onChange={e => setContact(e.target.value)} placeholder="e.g. +000 00 000 0000" />
          </div>
          <button type="submit" style={btnPrimary}>Next →</button>
        </form>
      )}

      {/* ── STEP 2 ──────────────────────────────────────── */}
      {step === 2 && (
        <form onSubmit={handleStep2}>
          <div style={fieldGap}>
            <label style={label} htmlFor="flockType">Flock Type *</label>
            <select id="flockType" style={input} value={flockType} onChange={e => setFlockType(e.target.value as 'broiler' | 'layer')}>
              <option value="broiler">Broiler (meat birds)</option>
              <option value="layer">Layer (egg production)</option>
            </select>
          </div>
          <div style={fieldGap}>
            <label style={label} htmlFor="birdsStocked">Birds Stocked *</label>
            <input id="birdsStocked" type="number" inputMode="numeric" style={input} value={birdsStocked} onChange={e => setBirdsStocked(e.target.value)} min="1" />
          </div>
          <div style={fieldGap}>
            <label style={label} htmlFor="startDate">Batch Start Date *</label>
            <input id="startDate" type="date" style={input} value={startDate} onChange={e => setStartDate(e.target.value)} />
          </div>

          {isPastStart && (
            <div style={fieldGap}>
              <label style={label} htmlFor="currentDayOfBatch">Current Day of Batch</label>
              <input id="currentDayOfBatch" type="number" inputMode="numeric" style={input} value={currentDayOfBatch || autoCurrentDay} onChange={e => setCurrentDayOfBatch(e.target.value)} min="1" placeholder="e.g. 14" />
              <small style={{ color: '#888' }}>Auto-calculated as day {autoCurrentDay} — adjust if needed.</small>
            </div>
          )}

          <div style={fieldGap}>
            <label style={label} htmlFor="initialInvestment">Initial Investment (USD)</label>
            <input id="initialInvestment" type="number" inputMode="decimal" style={input} value={initialInvestment} onChange={e => setInitialInvestment(e.target.value)} min="0" step="0.01" />
          </div>
          <div style={fieldGap}>
            <label style={label} htmlFor="chickCost">Cost of Day-Old Chicks (USD)</label>
            <input id="chickCost" type="number" inputMode="decimal" style={input} value={chickCost} onChange={e => setChickCost(e.target.value)} min="0" step="0.01" />
          </div>

          {flockType === 'broiler' ? (
            <div style={fieldGap}>
              <label style={label} htmlFor="targetMarketWeight">Target Market Weight (kg) *</label>
              <input id="targetMarketWeight" type="number" inputMode="decimal" style={input} value={targetMarketWeight} onChange={e => setTargetMarketWeight(e.target.value)} min="0.1" step="0.01" />
            </div>
          ) : (
            <div style={fieldGap}>
              <label style={label} htmlFor="expectedLayingAge">Expected Laying Age (days) *</label>
              <input id="expectedLayingAge" type="number" inputMode="numeric" style={input} value={expectedLayingAge} onChange={e => setExpectedLayingAge(e.target.value)} min="1" />
            </div>
          )}

          <div style={{ display: 'flex', gap: 12, marginTop: '0.5rem' }}>
            <button type="button" style={{ ...btnSecondary, flex: 1 }} onClick={() => { setError(''); setStep(1); }}>
              ← Back
            </button>
            <button type="submit" style={{ ...btnPrimary, flex: 2 }} disabled={submitting}>
              {submitting ? 'Creating…' : 'Create Farm & Batch'}
            </button>
          </div>
          <button
            type="button"
            onClick={async () => {
              // Skip batch creation — just create the farm
              setError('');
              setSubmitting(true);
              try {
                const token = await getIdToken();
                if (!token) { setError('Session expired. Please log in again.'); setSubmitting(false); return; }
                const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
                const farmRes = await fetch(`${API}/farms`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ name: farmName.trim(), location: location.trim(), contact: contact.trim() }),
                });
                if (!farmRes.ok) {
                  const body = await farmRes.json().catch(() => ({}));
                  throw new Error(body.message || 'Failed to create farm.');
                }
                const farmData = await farmRes.json();
                setFarm({ farmId: farmData.farmId, name: farmData.name, role: 'owner' });
                navigate('/dashboard', { replace: true });
              } catch (err: unknown) {
                setError(err instanceof Error ? err.message : 'Something went wrong.');
              } finally {
                setSubmitting(false);
              }
            }}
            disabled={submitting}
            style={{ ...btnSecondary, marginTop: 8, fontSize: '0.9rem', opacity: 0.8 }}
          >
            Skip — I'll add flocks later
          </button>
        </form>
      )}
    </div>
  );
}
