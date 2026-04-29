import { useState } from 'react';
import { useHouse, type House } from '../contexts/HouseContext';
import { useAuth } from '../contexts/AuthContext';
import { apiClient } from '../api/client';
import { useNavigate } from 'react-router-dom';

interface NewHouseForm {
  name: string;
  description: string;
  startDate: string;
  notes: string;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 44,
  padding: '0.5rem',
  borderRadius: 8,
  border: '1px solid #ccc',
  fontSize: '1rem',
  boxSizing: 'border-box',
};

export default function HouseListPage() {
  const { houses, refreshHouses, setActiveHouse } = useHouse();
  const { farm } = useAuth();
  const navigate = useNavigate();
  const role = farm?.role ?? 'viewer';

  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState<NewHouseForm>({
    name: '',
    description: '',
    startDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);

  const activeHouses = houses.filter((h) => h.status === 'active');
  const archivedHouses = houses.filter((h) => h.status === 'archived');

  const handleCreate = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await apiClient('/houses', {
        method: 'POST',
        body: {
          name: form.name,
          description: form.description || null,
          startDate: form.startDate,
          notes: form.notes || null,
        },
      });
      setSuccess('House created!');
      setShowNew(false);
      setForm({ name: '', description: '', startDate: new Date().toISOString().slice(0, 10), notes: '' });
      await refreshHouses();
    } catch (e: unknown) {
      setError((e as { message?: string })?.message || 'Failed to create house.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (h: House) => {
    try {
      await apiClient(`/houses/${h.houseId}`, { method: 'DELETE' });
      setArchiveConfirmId(null);
      await refreshHouses();
    } catch (e: unknown) {
      alert((e as { message?: string })?.message || 'Failed to archive house.');
    }
  };

  const houseCard = (h: House, isArchived = false) => (
    <div
      key={h.houseId}
      style={{
        background: '#fff',
        borderRadius: 10,
        padding: '0.75rem',
        boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
        marginBottom: '0.5rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{h.name}</div>
            {h.isDefault && (
              <span style={{ fontSize: '0.7rem', background: '#e8f5e9', color: '#2e7d32', padding: '2px 6px', borderRadius: 10, fontWeight: 600 }}>
                DEFAULT
              </span>
            )}
            {h.isMolting && (
              <span style={{ fontSize: '0.7rem', background: '#fff8e1', color: '#e65100', padding: '2px 6px', borderRadius: 10, fontWeight: 600 }}>
                🔄 MOLTING
              </span>
            )}
          </div>
          <div style={{ fontSize: '0.8rem', color: '#888' }}>
            Started {h.startDate}
            {h.description ? ` · ${h.description}` : ''}
          </div>
        </div>
      </div>

      {/* Inline archive confirmation */}
      {archiveConfirmId === h.houseId && (
        <div style={{ marginTop: 8, padding: '0.75rem', background: '#fff8e1', borderRadius: 8, border: '1px solid #ffe082' }}>
          <p style={{ margin: '0 0 8px', fontSize: '0.85rem', color: '#5d4037' }}>
            Archive "{h.name}"? It will be moved to archived.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => handleArchive(h)}
              style={{ flex: 1, minHeight: 40, borderRadius: 8, border: 'none', background: '#ff9800', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '0.85rem' }}
            >
              Yes, archive
            </button>
            <button
              onClick={() => setArchiveConfirmId(null)}
              style={{ flex: 1, minHeight: 40, borderRadius: 8, border: '1px solid #ccc', background: '#fff', color: '#555', cursor: 'pointer', fontSize: '0.85rem' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        {!isArchived && (
          <>
            <button
              onClick={() => { setActiveHouse(h); navigate(`/houses/${h.houseId}/dashboard`); }}
              style={{ flex: 1, minHeight: 44, borderRadius: 8, border: '1px solid #2196f3', background: '#fff', color: '#2196f3', cursor: 'pointer', fontSize: '0.85rem' }}
            >
              View Dashboard
            </button>
            {role === 'owner' && archiveConfirmId !== h.houseId && (
              <button
                onClick={() => setArchiveConfirmId(h.houseId)}
                style={{ minHeight: 44, padding: '0 0.75rem', borderRadius: 8, border: '1px solid #ff9800', background: '#fff', color: '#ff9800', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                Archive
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 0.75rem' }}>🏘️ Houses (Layers)</h1>

      {success && <div style={{ color: '#4caf50', marginBottom: 8, fontSize: '0.9rem' }}>✅ {success}</div>}
      {error && <div style={{ color: '#d32f2f', marginBottom: 8, fontSize: '0.9rem' }}>{error}</div>}

      {role === 'owner' && (
        <button
          onClick={() => setShowNew(!showNew)}
          style={{
            width: '100%',
            minHeight: 44,
            marginBottom: '0.75rem',
            borderRadius: 8,
            border: 'none',
            background: '#4caf50',
            color: '#fff',
            fontWeight: 600,
            cursor: 'pointer',
            fontSize: '1rem',
          }}
        >
          {showNew ? 'Cancel' : '+ New House'}
        </button>
      )}

      {showNew && (
        <div
          style={{
            background: '#fff',
            borderRadius: 10,
            padding: '0.75rem',
            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
            marginBottom: '0.75rem',
          }}
        >
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Name
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. East Pen, Main House"
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Description (optional)
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="e.g. Behind the barn"
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Start Date
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'block', marginBottom: 8, fontSize: '0.85rem' }}>
            Notes (optional)
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              style={inputStyle}
            />
          </label>
          <button
            onClick={handleCreate}
            disabled={saving || !form.name.trim()}
            style={{
              width: '100%',
              minHeight: 44,
              borderRadius: 8,
              border: 'none',
              background: '#2196f3',
              color: '#fff',
              fontWeight: 600,
              cursor: 'pointer',
              fontSize: '1rem',
              opacity: saving || !form.name.trim() ? 0.6 : 1,
            }}
          >
            {saving ? 'Creating…' : 'Create House'}
          </button>
        </div>
      )}

      <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>
        Active Houses
      </div>
      {activeHouses.length === 0 && (
        <div style={{ color: '#888', fontSize: '0.85rem' }}>No active houses.</div>
      )}
      {activeHouses.map((h) => houseCard(h))}

      {archivedHouses.length > 0 && (
        <>
          <div style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0.75rem 0 0.4rem', color: '#444' }}>
            Archived Houses
          </div>
          {archivedHouses.map((h) => houseCard(h, true))}
        </>
      )}
    </div>
  );
}
