interface ProfitAllocationVizProps {
  reinvestment: number;
  emergencyReserve: number;
  parentsSalary: number;
}

export default function ProfitAllocationViz({ reinvestment, emergencyReserve, parentsSalary }: ProfitAllocationVizProps) {
  const total = reinvestment + emergencyReserve + parentsSalary;
  if (total <= 0) {
    return (
      <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 8 }}>Profit Allocation (50/30/20)</div>
        <div style={{ color: '#888', fontSize: '0.85rem' }}>No profit to allocate yet.</div>
      </div>
    );
  }

  const items = [
    { label: 'Reinvestment (50%)', value: reinvestment, color: '#4caf50' },
    { label: 'Emergency Reserve (30%)', value: emergencyReserve, color: '#ff9800' },
    { label: "Parents' Salary (20%)", value: parentsSalary, color: '#2196f3' },
  ];

  return (
    <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
      <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 8 }}>Profit Allocation (50/30/20)</div>
      <div style={{ display: 'flex', borderRadius: 6, overflow: 'hidden', height: 20, marginBottom: 8 }}>
        {items.map((it) => (
          <div key={it.label} style={{ width: `${(it.value / total) * 100}%`, background: it.color }} />
        ))}
      </div>
      {items.map((it) => (
        <div key={it.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 2 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: it.color, display: 'inline-block' }} />
            {it.label}
          </span>
          <span style={{ fontWeight: 600 }}>${it.value.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}
