import { useBatch, type Batch } from '../../contexts/BatchContext';

/** Format a YYYY-MM-DD date string as "DD MMM YYYY" (e.g. "27 Apr 2026") */
function formatDateBracket(dateStr: string): string {
  const [year, month, day] = dateStr.split('-');
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export default function BatchSelectorDropdown() {
  const { batches, activeBatch, setActiveBatch } = useBatch();

  const activeBatches = batches
    .filter((b) => b.status === 'active')
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  if (activeBatches.length === 0) return null;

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
          {b.name} [{formatDateBracket(b.startDate)}] — {b.batchId.slice(0, 8)}
        </option>
      ))}
    </select>
  );
}
