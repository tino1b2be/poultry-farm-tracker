import { useBatch } from '../contexts/BatchContext';
import DailyEntryForm from '../components/forms/DailyEntryForm';
import { useNavigate } from 'react-router-dom';

export default function DailyEntryPage() {
  const { batches, activeBatch, setActiveBatch, loading } = useBatch();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <p style={{ color: '#666' }}>Loading…</p>
      </div>
    );
  }

  const activeBatches = batches.filter((b) => b.status === 'active');

  // No active batches at all
  if (activeBatches.length === 0) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>📝</div>
        <h2 style={{ marginBottom: 8, fontSize: '1.2rem' }}>Nothing to log yet</h2>
        <p style={{ color: '#666', marginBottom: '1.5rem', lineHeight: 1.5 }}>
          You don't have any active flocks. Create a broiler batch to start recording daily entries.
        </p>
        <button
          onClick={() => navigate('/batches')}
          style={{
            padding: '0.75rem 1.5rem',
            background: '#2e7d32',
            color: '#fff',
            border: 'none',
            borderRadius: 10,
            fontSize: '1rem',
            fontWeight: 600,
            cursor: 'pointer',
            minHeight: 44,
          }}
        >
          Set up your first flock →
        </button>
      </div>
    );
  }

  // Multiple active batches and none selected — show picker
  if (activeBatches.length > 1 && !activeBatch) {
    return <BatchPicker batches={activeBatches} onSelect={setActiveBatch} />;
  }

  // Single batch or one already selected — show form with a switch button if multiple exist
  return <DailyEntryForm onSwitchBatch={activeBatches.length > 1 ? () => setActiveBatch(null) : undefined} />;
}

function BatchPicker({
  batches,
  onSelect,
}: {
  batches: ReturnType<typeof useBatch>['batches'];
  onSelect: (b: ReturnType<typeof useBatch>['batches'][number]) => void;
}) {
  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h2 style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>📝 Daily Entry</h2>
      <p style={{ color: '#666', fontSize: '0.9rem', marginBottom: '1rem' }}>
        Which flock are you logging for today?
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {batches.map((batch) => (
          <button
            key={batch.batchId}
            onClick={() => onSelect(batch)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
              padding: '1rem',
              background: '#fff',
              border: '2px solid #e0e0e0',
              borderRadius: 12,
              cursor: 'pointer',
              textAlign: 'left',
              width: '100%',
              minHeight: 72,
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
            }}
          >
            <span style={{ fontSize: '2rem' }}>
              {batch.flockType === 'layer' ? '🥚' : '🐔'}
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1rem', color: '#222' }}>
                {batch.name}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#888', marginTop: 2 }}>
                {batch.flockType === 'layer' ? 'Layers' : 'Broilers'} · {batch.birdsStocked} birds
              </div>
            </div>
            <span style={{ marginLeft: 'auto', color: '#bbb', fontSize: '1.2rem' }}>›</span>
          </button>
        ))}
      </div>
    </div>
  );
}
