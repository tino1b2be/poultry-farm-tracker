interface DateRangeSelectorProps {
  startDate: string | null;
  endDate: string | null;
  onChange: (start: string | null, end: string | null) => void;
}

export default function DateRangeSelector({ startDate, endDate, onChange }: DateRangeSelectorProps) {
  const hasFilter = startDate !== null || endDate !== null;

  return (
    <div
      style={{
        background: '#fff',
        borderRadius: 10,
        padding: '0.75rem',
        boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
        marginBottom: '0.75rem',
      }}
    >
      <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 8 }}>Date Range Filter</div>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 120 }}>
          <span style={{ fontSize: '0.7rem', color: '#aaa', marginBottom: 2 }}>Start</span>
          <input
            type="date"
            value={startDate ?? ''}
            onChange={(e) => onChange(e.target.value || null, endDate)}
            style={{
              padding: '0.5rem',
              border: '1px solid #ddd',
              borderRadius: 8,
              fontSize: '0.85rem',
              color: '#222',
              background: '#fafafa',
              minHeight: 44,
            }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 120 }}>
          <span style={{ fontSize: '0.7rem', color: '#aaa', marginBottom: 2 }}>End</span>
          <input
            type="date"
            value={endDate ?? ''}
            onChange={(e) => onChange(startDate, e.target.value || null)}
            style={{
              padding: '0.5rem',
              border: '1px solid #ddd',
              borderRadius: 8,
              fontSize: '0.85rem',
              color: '#222',
              background: '#fafafa',
              minHeight: 44,
            }}
          />
        </label>
        {hasFilter && (
          <button
            onClick={() => onChange(null, null)}
            style={{
              padding: '0.5rem 1rem',
              border: 'none',
              borderRadius: 8,
              background: '#f0f0f0',
              color: '#555',
              fontSize: '0.85rem',
              cursor: 'pointer',
              minHeight: 44,
              alignSelf: 'flex-end',
            }}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
