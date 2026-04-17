interface ViewToggleProps {
  activeView: 'farm' | 'batch';
  onViewChange: (view: 'farm' | 'batch') => void;
}

const options: Array<{ key: 'farm' | 'batch'; label: string }> = [
  { key: 'farm', label: 'Farm Overview' },
  { key: 'batch', label: 'Batch View' },
];

export default function ViewToggle({ activeView, onViewChange }: ViewToggleProps) {
  return (
    <div
      role="tablist"
      aria-label="Dashboard view"
      style={{
        display: 'flex',
        background: '#f0f0f0',
        borderRadius: 12,
        padding: 3,
        marginBottom: '0.75rem',
        boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
      }}
    >
      {options.map(({ key, label }) => {
        const isActive = activeView === key;
        return (
          <button
            key={key}
            role="tab"
            aria-selected={isActive}
            onClick={() => onViewChange(key)}
            style={{
              flex: 1,
              minHeight: 44,
              padding: '0.5rem 0.75rem',
              fontSize: '0.9rem',
              fontWeight: isActive ? 600 : 400,
              color: isActive ? '#222' : '#888',
              background: isActive ? '#fff' : 'transparent',
              border: 'none',
              borderRadius: 10,
              cursor: 'pointer',
              transition: 'background 0.2s, color 0.2s, box-shadow 0.2s',
              boxShadow: isActive ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
