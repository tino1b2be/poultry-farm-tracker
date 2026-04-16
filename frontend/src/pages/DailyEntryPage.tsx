import { useBatch } from '../contexts/BatchContext';
import DailyEntryForm from '../components/forms/DailyEntryForm';

export default function DailyEntryPage() {
  const { activeBatch, loading } = useBatch();

  if (loading) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <p style={{ color: '#666' }}>Loading batch…</p>
      </div>
    );
  }

  if (!activeBatch) {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <h2 style={{ marginBottom: 8 }}>📝 Daily Entry</h2>
        <p style={{ color: '#666' }}>
          No active batch found. Create a batch from the Menu to start recording daily entries.
        </p>
      </div>
    );
  }

  return <DailyEntryForm />;
}
