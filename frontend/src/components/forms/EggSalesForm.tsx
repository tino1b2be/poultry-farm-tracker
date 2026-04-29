import { useState } from 'react';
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

const fieldGroup: React.CSSProperties = { marginBottom: 12 };

export default function EggSalesForm() {
  const { houses, activeHouse, setActiveHouse, loading: housesLoading } = useHouse();
  const activeHouses = houses.filter((h) => h.status === 'active');

  const [date, setDate] = useState(toYMD(new Date()));
  const [buyerName, setBuyerName] = useState('');
  const [cratesSold, setCratesSold] = useState('');
  const [pricePerCrate, setPricePerCrate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const crates = parseFloat(cratesSold) || 0;
  const price = parseFloat(pricePerCrate) || 0;
  const totalRevenue = crates > 0 && price > 0 ? crates * price : 0;

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (cratesSold === '' || isNaN(crates) || crates <= 0) {
      errs.cratesSold = 'Crates sold must be a positive number';
    }
    if (pricePerCrate === '' || isNaN(price) || price <= 0) {
      errs.pricePerCrate = 'Price per crate must be a positive number';
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!activeHouse) return;
    if (!validate()) return;

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await apiClient(`/houses/${activeHouse.houseId}/egg-sales`, {
        method: 'POST',
        body: {
          date,
          buyerName: buyerName || 'Unknown',
          cratesSold: parseFloat(cratesSold),
          pricePerCrate: parseFloat(pricePerCrate),
          paymentMethod,
          notes: notes || null,
        },
      });
      setSuccessMsg('Egg sale saved!');
      setBuyerName('');
      setCratesSold('');
      setPricePerCrate('');
      setNotes('');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || 'Failed to save';
      setError(msg);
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
        <h2 style={{ marginBottom: 8 }}>🥚 Egg Sales</h2>
        <p style={{ color: '#666', fontSize: '1rem' }}>
          Egg sales require a layer house. Create a house first.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 120px)', maxHeight: 'calc(100vh - 120px)' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>🥚 Egg Sales</h2>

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

        {/* Always show house selector when multiple houses exist */}
        {activeHouses.length > 1 && (
          <div style={fieldGroup}>
            <label htmlFor="es-house" style={labelStyle}>House</label>
            <select
              id="es-house"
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
          <label htmlFor="es-date" style={labelStyle}>Date</label>
          <input id="es-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="es-buyer" style={labelStyle}>Buyer name</label>
          <input id="es-buyer" type="text" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} placeholder="Buyer name" style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="es-crates" style={labelStyle}>Crates sold</label>
          <input id="es-crates" type="number" inputMode="decimal" min="0" step="0.5" value={cratesSold} onChange={(e) => setCratesSold(e.target.value)} placeholder="e.g. 5" style={inputStyle} aria-invalid={!!validationErrors.cratesSold} />
          {validationErrors.cratesSold && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.cratesSold}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="es-price" style={labelStyle}>Price per crate (USD)</label>
          <input id="es-price" type="number" inputMode="decimal" min="0" step="0.01" value={pricePerCrate} onChange={(e) => setPricePerCrate(e.target.value)} placeholder="e.g. 3.50" style={inputStyle} aria-invalid={!!validationErrors.pricePerCrate} />
          {validationErrors.pricePerCrate && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.pricePerCrate}</span>}
        </div>

        <div style={{ ...fieldGroup, padding: '10px 12px', background: '#e8f5e9', borderRadius: 8 }}>
          <span style={{ fontWeight: 600, color: '#2e7d32' }}>Total Revenue: ${totalRevenue.toFixed(2)}</span>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="es-payment" style={labelStyle}>Payment method</label>
          <select id="es-payment" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} style={inputStyle}>
            <option value="cash">Cash</option>
            <option value="mobile_money">Mobile Money</option>
            <option value="bank_transfer">Bank Transfer</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="es-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="es-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Egg Sale'}
        </button>
      </div>
    </div>
  );
}
