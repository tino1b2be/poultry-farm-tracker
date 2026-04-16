interface HomeUseSummaryCardProps {
  totalItemsWithdrawn: number;
  totalMarketValue: number;
}

export default function HomeUseSummaryCard({ totalItemsWithdrawn, totalMarketValue }: HomeUseSummaryCardProps) {
  if (totalItemsWithdrawn === 0 && totalMarketValue === 0) return null;

  return (
    <div style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
      <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 6 }}>🏠 Home Use Summary</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 2 }}>
        <span>Items withdrawn</span>
        <span style={{ fontWeight: 600 }}>{totalItemsWithdrawn}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 2 }}>
        <span>Market value</span>
        <span style={{ fontWeight: 600 }}>${totalMarketValue.toFixed(2)}</span>
      </div>
      <div style={{ fontSize: '0.75rem', color: '#888', marginTop: 4 }}>
        Potential revenue if sold: ${totalMarketValue.toFixed(2)}
      </div>
    </div>
  );
}
