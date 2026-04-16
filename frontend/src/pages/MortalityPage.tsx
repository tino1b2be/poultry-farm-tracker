import { useSearchParams } from 'react-router-dom';
import { useBatch } from '../contexts/BatchContext';
import MortalityDetailForm from '../components/forms/MortalityDetailForm';

export default function MortalityPage() {
  const { activeBatch, loading } = useBatch();
  const [searchParams] = useSearchParams();
  const initialDate = searchParams.get('date') || undefined;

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
        <h2 style={{ marginBottom: 8 }}>☠️ Mortality Detail</h2>
        <p style={{ color: '#666' }}>
          No active batch found. Create a batch from the Menu to start recording.
        </p>
      </div>
    );
  }

  return <MortalityDetailForm initialDate={initialDate} />;
}
