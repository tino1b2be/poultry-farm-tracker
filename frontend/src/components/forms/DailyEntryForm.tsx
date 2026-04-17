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

interface DailyEntry {
  date: string;
  feedKg: number;
  waterL: number;
  mortalityCount: number;
  eggsCollected: number | null;
  notes: string;
  birdAge?: number;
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

export default function DailyEntryForm() {
  const { activeBatch } = useBatch();
  const [selectedDate, setSelectedDate] = useState(toYMD(new Date()));
  const [feedKg, setFeedKg] = useState('');
  const [waterL, setWaterL] = useState('');
  const [mortalityCount, setMortalityCount] = useState('0');
  const [eggsCollected, setEggsCollected] = useState('');
  const [notes, setNotes] = useState('');
  const [entryDates, setEntryDates] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const isLayer = activeBatch?.flockType === 'layer';
  const birdAge = activeBatch ? calcBirdAge(activeBatch.startDate, selectedDate) : null;

  // Fetch all daily entries to populate calendar strip
  const fetchEntryDates = useCallback(async () => {
    if (!activeBatch) return;
    try {
      const { data } = await apiClient<{ entries: { date: string }[] }>(
        `/batches/${activeBatch.batchId}/daily`,
      );
      const dates = new Set((data.entries || []).map((e) => e.date));
      setEntryDates(dates);
    } catch {
      // silent — calendar strip just won't show colors
    }
  }, [activeBatch]);

  useEffect(() => {
    fetchEntryDates();
  }, [fetchEntryDates]);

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
        setFeedKg(data.feedKg != null ? String(data.feedKg) : '');
        setWaterL(data.waterL != null ? String(data.waterL) : '');
        setMortalityCount(data.mortalityCount != null ? String(data.mortalityCount) : '0');
        setEggsCollected(data.eggsCollected != null ? String(data.eggsCollected) : '');
        setNotes(data.notes || '');
      }
    } catch (err: unknown) {
      // 404 means no entry yet — clear form
      const status = (err as { status?: number })?.status;
      if (status === 404) {
        setFeedKg('');
        setWaterL('');
        setMortalityCount('0');
        setEggsCollected('');
        setNotes('');
      }
    } finally {
      setLoadingEntry(false);
    }
  }, [activeBatch, selectedDate]);

  useEffect(() => {
    loadEntry();
  }, [loadEntry]);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    const feed = parseFloat(feedKg);
    const water = parseFloat(waterL);
    const mort = parseInt(mortalityCount, 10);

    if (feedKg === '' || isNaN(feed) || feed < 0) {
      errs.feedKg = 'Feed must be a non-negative number';
    }
    if (waterL === '' || isNaN(water) || water < 0) {
      errs.waterL = 'Water must be a non-negative number';
    }
    if (isNaN(mort) || mort < 0) {
      errs.mortalityCount = 'Mortality must be a non-negative integer';
    }
    if (isLayer) {
      const eggs = parseInt(eggsCollected, 10);
      if (eggsCollected === '' || isNaN(eggs) || eggs < 0) {
        errs.eggsCollected = 'Eggs collected must be a non-negative integer';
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

    const payload: Record<string, unknown> = {
      date: selectedDate,
      feedKg: parseFloat(feedKg),
      waterL: parseFloat(waterL),
      mortalityCount: parseInt(mortalityCount, 10),
      notes: notes || null,
    };
    if (isLayer) {
      payload.eggsCollected = parseInt(eggsCollected, 10);
    }

    try {
      await apiClient(`/batches/${activeBatch.batchId}/daily`, {
        method: 'POST',
        body: payload,
      });
      setSuccessMsg('Entry saved successfully!');
      // Update calendar strip
      setEntryDates((prev) => new Set([...prev, selectedDate]));
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || 'Failed to save entry';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDateSelect = (date: string) => {
    setSelectedDate(date);
  };

  if (!activeBatch) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <p style={{ color: '#666', fontSize: '1rem' }}>
          No active batch. Please create a batch first.
        </p>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: 'calc(100vh - 120px)',
        maxHeight: 'calc(100vh - 120px)',
        position: 'relative',
      }}
    >
      {/* Toast success message — fixed overlay so it's always visible */}
      {successMsg && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: 60,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            padding: '12px 24px',
            background: '#2e7d32',
            color: '#fff',
            borderRadius: 10,
            fontWeight: 600,
            fontSize: '0.95rem',
            boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
            textAlign: 'center',
            maxWidth: '90vw',
          }}
        >
          ✅ {successMsg}
        </div>
      )}

      {/* Toast error message — fixed overlay */}
      {error && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: 60,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            padding: '12px 24px',
            background: '#c62828',
            color: '#fff',
            borderRadius: 10,
            fontWeight: 600,
            fontSize: '0.95rem',
            boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
            textAlign: 'center',
            maxWidth: '90vw',
          }}
        >
          {error}
        </div>
      )}

      {/* Calendar Strip */}
      <div style={{ padding: '8px 12px 0', background: '#fafafa', borderBottom: '1px solid #e0e0e0' }}>
        <CalendarStrip
          selectedDate={selectedDate}
          entryDates={entryDates}
          onSelectDate={handleDateSelect}
        />
      </div>

      {/* Scrollable form area */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        {/* Bird age display */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
            padding: '8px 12px',
            background: '#e8f5e9',
            borderRadius: 8,
          }}
        >
          <span style={{ fontWeight: 600, color: '#2e7d32' }}>
            📅 {selectedDate}
          </span>
          <span style={{ fontWeight: 600, color: '#1b5e20' }}>
            🐣 Day {birdAge != null && birdAge > 0 ? birdAge : '—'}
          </span>
        </div>

        {loadingEntry && (
          <p style={{ textAlign: 'center', color: '#666', fontSize: '0.9rem' }}>Loading entry…</p>
        )}

        {/* Feed */}
        <div style={fieldGroup}>
          <label htmlFor="feedKg" style={labelStyle}>Feed given (kg)</label>
          <input
            id="feedKg"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.1"
            value={feedKg}
            onChange={(e) => setFeedKg(e.target.value)}
            placeholder="e.g. 25.5"
            style={inputStyle}
            aria-invalid={!!validationErrors.feedKg}
          />
          {validationErrors.feedKg && (
            <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.feedKg}</span>
          )}
        </div>

        {/* Water */}
        <div style={fieldGroup}>
          <label htmlFor="waterL" style={labelStyle}>Water given (L)</label>
          <input
            id="waterL"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.1"
            value={waterL}
            onChange={(e) => setWaterL(e.target.value)}
            placeholder="e.g. 50"
            style={inputStyle}
            aria-invalid={!!validationErrors.waterL}
          />
          {validationErrors.waterL && (
            <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.waterL}</span>
          )}
        </div>

        {/* Mortality */}
        <div style={fieldGroup}>
          <label htmlFor="mortalityCount" style={labelStyle}>Mortality count</label>
          <input
            id="mortalityCount"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={mortalityCount}
            onChange={(e) => setMortalityCount(e.target.value)}
            placeholder="0"
            style={inputStyle}
            aria-invalid={!!validationErrors.mortalityCount}
          />
          {validationErrors.mortalityCount && (
            <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.mortalityCount}</span>
          )}
        </div>

        {/* Eggs (layers only) */}
        {isLayer && (
          <div style={fieldGroup}>
            <label htmlFor="eggsCollected" style={labelStyle}>Eggs collected</label>
            <input
              id="eggsCollected"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              value={eggsCollected}
              onChange={(e) => setEggsCollected(e.target.value)}
              placeholder="e.g. 120"
              style={inputStyle}
              aria-invalid={!!validationErrors.eggsCollected}
            />
            {validationErrors.eggsCollected && (
              <span style={{ color: '#c62828', fontSize: '0.8rem' }}>{validationErrors.eggsCollected}</span>
            )}
          </div>
        )}

        {/* Notes */}
        <div style={fieldGroup}>
          <label htmlFor="notes" style={labelStyle}>Notes (optional)</label>
          <textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Any observations…"
            rows={2}
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </div>
      </div>

      {/* Sticky Save button — always visible */}
      <div
        style={{
          padding: '12px 16px',
          borderTop: '1px solid #e0e0e0',
          background: '#fff',
        }}
      >
        <button
          onClick={handleSave}
          disabled={saving || loadingEntry}
          style={{
            width: '100%',
            padding: '14px',
            fontSize: '1.1rem',
            fontWeight: 700,
            borderRadius: 10,
            border: 'none',
            background: saving ? '#a5d6a7' : '#2e7d32',
            color: '#fff',
            cursor: saving ? 'not-allowed' : 'pointer',
            minHeight: 48,
          }}
        >
          {saving ? 'Saving…' : 'Save Entry'}
        </button>
      </div>
    </div>
  );
}
