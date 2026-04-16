interface MetricCardProps {
  label: string;
  value: string | number | null;
  unit?: string;
  color?: string;
}

export default function MetricCard({ label, value, unit, color }: MetricCardProps) {
  const display = value === null || value === undefined ? 'N/A' : `${value}${unit ? ` ${unit}` : ''}`;

  return (
    <div
      style={{
        background: '#fff',
        borderRadius: 10,
        padding: '0.75rem',
        boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: '0.75rem', color: '#888', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: '1.15rem', fontWeight: 700, color: color || '#222' }}>{display}</div>
    </div>
  );
}
