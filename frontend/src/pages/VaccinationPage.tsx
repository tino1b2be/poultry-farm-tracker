import { useBatch } from '../contexts/BatchContext';
import VaccinationForm from '../components/forms/VaccinationForm';

export default function VaccinationPage() {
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
        <h2 style={{ marginBottom: 8 }}>💉 Vaccinations</h2>
        <p style={{ color: '#666' }}>
          No active batch found. Create a batch from the Menu to start recording.
        </p>
      </div>
    );
  }

  return <VaccinationForm />;
}
