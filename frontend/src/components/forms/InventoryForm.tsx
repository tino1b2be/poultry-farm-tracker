import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../api/client';

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface InventoryItem {
  itemName: string;
  runningBalance: number;
  unit: string;
}

interface InventoryRecord {
  recordId: string;
  date: string;
  itemName: string;
  quantityIn: number;
  quantityUsed: number;
  unit: string;
  runningBalance: number;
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

export default function InventoryForm() {
  const [date, setDate] = useState(toYMD(new Date()));
  const [itemName, setItemName] = useState('');
  const [quantityIn, setQuantityIn] = useState('');
  const [quantityUsed, setQuantityUsed] = useState('');
  const [unit, setUnit] = useState('kg');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [balanceWarning, setBalanceWarning] = useState('');

  const fetchItems = useCallback(async () => {
    setLoadingItems(true);
    try {
      const { data } = await apiClient<{ inventory: InventoryRecord[] }>('/farms/inventory');
      const records = data.inventory || [];
      // Build running balances per item from the latest record
      const balanceMap = new Map<string, InventoryItem>();
      for (const r of records) {
        // Keep the last record per item (records should be sorted)
        balanceMap.set(r.itemName, {
          itemName: r.itemName,
          runningBalance: r.runningBalance,
          unit: r.unit,
        });
      }
      setItems(Array.from(balanceMap.values()));
    } catch {
      // silent
    } finally {
      setLoadingItems(false);
    }
  }, []);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!itemName.trim()) errs.itemName = 'Item name is required';
    const qIn = parseFloat(quantityIn);
    const qUsed = parseFloat(quantityUsed);
    if (quantityIn === '' || isNaN(qIn) || qIn < 0) {
      errs.quantityIn = 'Quantity in must be a non-negative number';
    }
    if (quantityUsed === '' || isNaN(qUsed) || qUsed < 0) {
      errs.quantityUsed = 'Quantity used must be a non-negative number';
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    setBalanceWarning('');
    try {
      const { data } = await apiClient<{ recordId: string; runningBalance: number }>('/farms/inventory', {
        method: 'POST',
        body: {
          date,
          itemName: itemName.trim(),
          quantityIn: parseFloat(quantityIn),
          quantityUsed: parseFloat(quantityUsed),
          unit,
          notes: notes || null,
        },
      });
      setSuccessMsg('Inventory entry saved!');
      if (data.runningBalance < 0) {
        setBalanceWarning(`Warning: ${itemName.trim()} balance is now negative (${data.runningBalance})`);
      }
      setItemName('');
      setQuantityIn('');
      setQuantityUsed('');
      setNotes('');
      fetchItems();
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || 'Failed to save';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 120px)', maxHeight: 'calc(100vh - 120px)' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: '#333' }}>📦 Inventory</h2>

        {successMsg && (
          <div role="alert" style={{ padding: '10px 14px', background: '#c8e6c9', color: '#2e7d32', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            ✅ {successMsg}
          </div>
        )}
        {balanceWarning && (
          <div role="alert" style={{ padding: '10px 14px', background: '#fff3e0', color: '#e65100', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            ⚠️ {balanceWarning}
          </div>
        )}
        {error && (
          <div role="alert" style={{ padding: '10px 14px', background: '#ffcdd2', color: '#c62828', borderRadius: 8, marginBottom: 12, fontWeight: 600, textAlign: 'center' }}>
            {error}
          </div>
        )}

        <div style={fieldGroup}>
          <label htmlFor="inv-date" style={labelStyle}>Date</label>
          <input id="inv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </div>

        <div style={fieldGroup}>
          <label htmlFor="inv-item" style={labelStyle}>Item name</label>
          <input id="inv-item" type="text" value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="e.g. Starter Feed, Antibiotics" style={inputStyle} aria-invalid={!!validationErrors.itemName} />
          {validationErrors.itemName && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.itemName}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="inv-in" style={labelStyle}>Quantity in</label>
          <input id="inv-in" type="number" inputMode="decimal" min="0" step="0.1" value={quantityIn} onChange={(e) => setQuantityIn(e.target.value)} placeholder="0" style={inputStyle} aria-invalid={!!validationErrors.quantityIn} />
          {validationErrors.quantityIn && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.quantityIn}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="inv-used" style={labelStyle}>Quantity used</label>
          <input id="inv-used" type="number" inputMode="decimal" min="0" step="0.1" value={quantityUsed} onChange={(e) => setQuantityUsed(e.target.value)} placeholder="0" style={inputStyle} aria-invalid={!!validationErrors.quantityUsed} />
          {validationErrors.quantityUsed && <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.quantityUsed}</span>}
        </div>

        <div style={fieldGroup}>
          <label htmlFor="inv-unit" style={labelStyle}>Unit</label>
          <select id="inv-unit" value={unit} onChange={(e) => setUnit(e.target.value)} style={inputStyle}>
            <option value="kg">kg</option>
            <option value="L">L</option>
            <option value="pieces">Pieces</option>
            <option value="bags">Bags</option>
          </select>
        </div>

        <div style={fieldGroup}>
          <label htmlFor="inv-notes" style={labelStyle}>Notes (optional)</label>
          <textarea id="inv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…" rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>

        {/* Inventory items list with running balances */}
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: '1rem', color: '#333', marginBottom: 8 }}>📊 Current Stock</h3>
          {loadingItems && <p style={{ color: '#666', fontSize: '0.9rem' }}>Loading inventory…</p>}
          {!loadingItems && items.length === 0 && (
            <p style={{ color: '#999', fontSize: '0.9rem' }}>No inventory items yet.</p>
          )}
          {items.map((item) => (
            <div
              key={item.itemName}
              style={{
                padding: '8px 12px',
                background: item.runningBalance < 0 ? '#fff3e0' : '#f5f5f5',
                borderRadius: 8,
                marginBottom: 6,
                fontSize: '0.9rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span style={{ fontWeight: 600 }}>{item.itemName}</span>
              <span style={{ color: item.runningBalance < 0 ? '#e65100' : '#333', fontWeight: 600 }}>
                {item.runningBalance} {item.unit}
                {item.runningBalance < 0 && ' ⚠️'}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700, borderRadius: 10, border: 'none', background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48 }}>
          {saving ? 'Saving…' : 'Save Inventory Entry'}
        </button>
      </div>
    </div>
  );
}
