import { useState, useEffect, useCallback } from 'react';
import { useBatch } from '../../contexts/BatchContext';
import { apiClient } from '../../api/client';
import CalendarStrip from '../CalendarStrip';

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

function formatTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

interface DailyEntry {
  date: string;
  feedKg: number;
  waterL: number;
  mortalityCount: number;
  eggsCollected: number | null;
  notes: string;
  updatedAt?: string;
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

export default function DailyEntryForm({ onSwitchBatch }: { onSwitchBatch?: () => void }) {
  const { activeBatch } = useBatch();
  const today = toYMD(new Date());
  const [selectedDate, setSelectedDate] = useState(today);

  // Core fields (always visible)
  const [mortalityCount, setMortalityCount] = useState('0');
  const [eggsCollected, setEggsCollected] = useState('');
  const [notes, setNotes] = useState('');

  // Secondary fields (behind "Record more")
  const [feedKg, setFeedKg] = useState('');
  const [waterL, setWaterL] = useState('');
  const [showMore, setShowMore] = useState(false);

  const [entryDates, setEntryDates] = useState<Set<string>>(new Set());
  const [todayLoggedAt, setTodayLoggedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const isLayer = activeBatch?.flockType === 'layer';
  const birdAge = activeBatch ? calcBirdAge(activeBatch.startDate, selectedDate) : null;
  const isToday = selectedDate === today;

  // Fetch all entry dates for calendar strip
  const fetchEntryDates = useCallback(async () => {
    if (!activeBatch) return;
    try {
      const { data } = await apiClient<{ entries: { date: string; updatedAt?: string }[] }>(
        `/batches/${activeBatch.batchId}/daily`,
      );
      const entries = data.entries || [];
      setEntryDates(new Set(entries.map((e) => e.date)));
      // Check if today is already logged
      const todayEntry = entries.find((e) => e.date === today);
      setTodayLoggedAt(todayEntry?.updatedAt ?? (todayEntry ? 'logged' : null));
    } catch {
      // silent
    }
  }, [activeBatch, today]);

  useEffect(() => { fetchEntryDates(); }, [fetchEntryDates]);

  // Load existing entry when date changes
  const loadEntry = useCallback(async () => {
    if (!activeBatch) return;
    setLoadingEntry(true);
    setError('');
    setSuccessMsg('');
    setValidationErrors({});
    try {
      const { data } = await apiClient<DailyEntry>(
        `/batches/${activeBatch.batchId}/daily/${selectedDate}`,
      );
      if (data) {
        setMortalityCount(data.mortalityCount != null ? String(data.mortalityCount) : '0');
        setEggsCollected(data.eggsCollected != null ? String(data.eggsCollected) : '');
        setNotes(data.notes || '');
        setFeedKg(data.feedKg != null ? String(data.feedKg) : '');
        setWaterL(data.waterL != null ? String(data.waterL) : '');
        // Auto-expand secondary fields if they have data
        if (data.feedKg || data.waterL) setShowMore(true);
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 404) {
        setMortalityCount('0');
        setEggsCollected('');
        setNotes('');
        setFeedKg('');
        setWaterL('');
        setShowMore(false);
      }
    } finally {
      setLoadingEntry(false);
    }
  }, [activeBatch, selectedDate]);

  useEffect(() => { loadEntry(); }, [loadEntry]);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    const mort = parseInt(mortalityCount, 10);
    if (isNaN(mort) || mort < 0) errs.mortalityCount = 'Must be 0 or more';

    if (isLayer) {
      const eggs = parseInt(eggsCollected, 10);
      if (eggsCollected === '' || isNaN(eggs) || eggs < 0) errs.eggsCollected = 'Must be 0 or more';
    }
    if (showMore) {
      const feed = parseFloat(feedKg);
      const water = parseFloat(waterL);
      if (feedKg !== '' && (isNaN(feed) || feed < 0)) errs.feedKg = 'Must be a positive number';
      if (waterL !== '' && (isNaN(water) || water < 0)) errs.waterL = 'Must be a positive number';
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

    const payload: Record<string, unknown> = {
      date: selectedDate,
      mortalityCount: parseInt(mortalityCount, 10),
      feedKg: feedKg !== '' ? parseFloat(feedKg) : 0,
      waterL: waterL !== '' ? parseFloat(waterL) : 0,
      notes: notes || null,
    };
    if (isLayer) payload.eggsCollected = parseInt(eggsCollected, 10);

    try {
      await apiClient(`/batches/${activeBatch.batchId}/daily`, { method: 'POST', body: payload });
      setSuccessMsg('Entry saved!');
      setEntryDates((prev: Set<string>) => new Set([...prev, selectedDate]));
      if (isToday) setTodayLoggedAt(new Date().toISOString());
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: unknown) {
      setError((err as { message?: string })?.message || 'Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!activeBatch) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 120px)' }}>

      {/* Toast messages */}
      {successMsg && (
        <div role="alert" style={{
          position: 'fixed', top: 60, left: '50%', transform: 'translateX(-50%)',
          zIndex: 1000, padding: '12px 24px', background: '#2e7d32', color: '#fff',
          borderRadius: 10, fontWeight: 600, fontSize: '0.95rem',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)', maxWidth: '90vw',
        }}>✅ {successMsg}</div>
      )}
      {error && (
        <div role="alert" style={{
          position: 'fixed', top: 60, left: '50%', transform: 'translateX(-50%)',
          zIndex: 1000, padding: '12px 24px', background: '#c62828', color: '#fff',
          borderRadius: 10, fontWeight: 600, fontSize: '0.95rem',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)', maxWidth: '90vw',
        }}>{error}</div>
      )}

      {/* Calendar strip */}
      <div style={{ padding: '8px 12px 0', background: '#fafafa', borderBottom: '1px solid #e0e0e0' }}>
        <CalendarStrip selectedDate={selectedDate} entryDates={entryDates} onSelectDate={setSelectedDate} />
      </div>

      {/* Scrollable form */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>

        {/* Today's status pill */}
        {isToday && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            padding: '8px 12px', borderRadius: 8, marginBottom: 12,
            background: todayLoggedAt ? '#e8f5e9' : '#fff8e1',
            border: `1px solid ${todayLoggedAt ? '#a5d6a7' : '#ffe082'}`,
          }}>
            <span style={{ fontSize: '1rem' }}>{todayLoggedAt ? '✅' : '🟡'}</span>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: todayLoggedAt ? '#2e7d32' : '#f57f17' }}>
              {todayLoggedAt && todayLoggedAt !== 'logged'
                ? `Logged today at ${formatTime(todayLoggedAt)} — tap Save to update`
                : todayLoggedAt
                ? 'Logged today — tap Save to update'
                : 'Not yet logged today'}
            </span>
          </div>
        )}

        {/* Batch context bar */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          marginBottom: 12, padding: '8px 12px', background: '#f5f5f5', borderRadius: 8,
        }}>
          <span style={{ fontWeight: 600, color: '#444', fontSize: '0.9rem' }}>
            {activeBatch.name}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ color: '#888', fontSize: '0.85rem' }}>
              Day {birdAge != null && birdAge > 0 ? birdAge : '—'}
            </span>
            {onSwitchBatch && (
              <button
                onClick={onSwitchBatch}
                style={{
                  padding: '2px 8px', fontSize: '0.75rem', fontWeight: 600,
                  border: '1px solid #ccc', borderRadius: 6, background: '#fff',
                  cursor: 'pointer', color: '#555', minHeight: 28,
                }}
              >
                Switch
              </button>
            )}
          </div>
        </div>

        {loadingEntry && (
          <p style={{ textAlign: 'center', color: '#666', fontSize: '0.9rem' }}>Loading…</p>
        )}

        {/* ── Core fields ── */}

        {/* Eggs collected (layers — most important, first) */}
        {isLayer && (
          <div style={fieldGroup}>
            <label htmlFor="eggsCollected" style={labelStyle}>🥚 Eggs collected</label>
            <input
              id="eggsCollected" type="number" inputMode="numeric" min="0" step="1"
              value={eggsCollected} onChange={(e) => setEggsCollected(e.target.value)}
              placeholder="e.g. 120" style={inputStyle}
              aria-invalid={!!validationErrors.eggsCollected}
            />
            {validationErrors.eggsCollected && (
              <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.eggsCollected}</span>
            )}
          </div>
        )}

        {/* Mortality */}
        <div style={fieldGroup}>
          <label htmlFor="mortalityCount" style={labelStyle}>💀 Deaths today</label>
          <input
            id="mortalityCount" type="number" inputMode="numeric" min="0" step="1"
            value={mortalityCount} onChange={(e) => setMortalityCount(e.target.value)}
            placeholder="0" style={inputStyle}
            aria-invalid={!!validationErrors.mortalityCount}
          />
          {validationErrors.mortalityCount && (
            <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.mortalityCount}</span>
          )}
        </div>

        {/* Notes */}
        <div style={fieldGroup}>
          <label htmlFor="notes" style={labelStyle}>📝 Notes (optional)</label>
          <textarea
            id="notes" value={notes} onChange={(e) => setNotes(e.target.value)}
            placeholder="Any observations…" rows={2}
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </div>

        {/* ── Progressive disclosure: feed & water ── */}
        <button
          onClick={() => setShowMore((v: boolean) => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            width: '100%', padding: '10px 0', border: 'none', borderTop: '1px solid #eee',
            background: 'transparent', cursor: 'pointer', color: '#2e7d32',
            fontSize: '0.9rem', fontWeight: 600, marginBottom: showMore ? 12 : 0,
          }}
        >
          <span style={{ fontSize: '1rem' }}>{showMore ? '▾' : '▸'}</span>
          {showMore ? 'Hide feed & water details' : '+ Record feed & water'}
        </button>

        {showMore && (
          <>
            <div style={fieldGroup}>
              <label htmlFor="feedKg" style={labelStyle}>🌾 Feed given (kg)</label>
              <input
                id="feedKg" type="number" inputMode="decimal" min="0" step="0.1"
                value={feedKg} onChange={(e) => setFeedKg(e.target.value)}
                placeholder="e.g. 25.5" style={inputStyle}
                aria-invalid={!!validationErrors.feedKg}
              />
              {validationErrors.feedKg && (
                <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.feedKg}</span>
              )}
            </div>
            <div style={fieldGroup}>
              <label htmlFor="waterL" style={labelStyle}>💧 Water given (L)</label>
              <input
                id="waterL" type="number" inputMode="decimal" min="0" step="0.1"
                value={waterL} onChange={(e) => setWaterL(e.target.value)}
                placeholder="e.g. 50" style={inputStyle}
                aria-invalid={!!validationErrors.waterL}
              />
              {validationErrors.waterL && (
                <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.waterL}</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Sticky save button */}
      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0e0', background: '#fff' }}>
        <button
          onClick={handleSave} disabled={saving || loadingEntry}
          style={{
            width: '100%', padding: '14px', fontSize: '1.1rem', fontWeight: 700,
            borderRadius: 10, border: 'none',
            background: saving ? '#a5d6a7' : '#2e7d32', color: '#fff',
            cursor: saving ? 'not-allowed' : 'pointer', minHeight: 48,
          }}
        >
          {saving ? 'Saving…' : 'Save Entry'}
        </button>
      </div>
    </div>
  );
}
