import { useBatch, type Batch } from '../../contexts/BatchContext';

export default function BatchSelectorDropdown() {
  const { batches, activeBatch, setActiveBatch } = useBatch();
  const activeBatches = batches.filter((b) => b.status === 'active');

  if (activeBatches.length <= 1) return null;

  return (
    <select
      value={activeBatch?.batchId || ''}
      onChange={(e) => {
        const b = activeBatches.find((x) => x.batchId === e.target.value) || null;
        setActiveBatch(b);
      }}
      aria-label="Select batch"
      style={{
        width: '100%',
        minHeight: 44,
        padding: '0.5rem',
        fontSize: '1rem',
        borderRadius: 8,
        border: '1px solid #ccc',
        background: '#fff',
        marginBottom: '0.75rem',
      }}
    >
      {activeBatches.map((b) => (
        <option key={b.batchId} value={b.batchId}>
          {b.name} ({b.flockType})
        </option>
      ))}
    </select>
  );
}
