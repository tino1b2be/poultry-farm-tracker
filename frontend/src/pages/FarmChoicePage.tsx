import { useNavigate } from 'react-router-dom';

export default function FarmChoicePage() {
  const navigate = useNavigate();

  return (
    <div style={{ maxWidth: 400, margin: '0 auto', padding: '2rem 1rem', textAlign: 'center' }}>
      <h1 style={{ marginBottom: '0.5rem' }}>🐔 Welcome!</h1>
      <p style={{ color: '#666', marginBottom: '2rem', fontSize: '0.95rem' }}>
        You're not part of a farm yet. How would you like to get started?
      </p>

      <button
        onClick={() => navigate('/onboard')}
        style={{
          width: '100%',
          padding: '1rem',
          fontSize: '1.1rem',
          fontWeight: 600,
          borderRadius: 12,
          border: '2px solid #4CAF50',
          background: '#4CAF50',
          color: '#fff',
          cursor: 'pointer',
          marginBottom: '1rem',
          minHeight: 56,
        }}
      >
        🏠 Create a New Farm
      </button>

      <button
        onClick={() => navigate('/join')}
        style={{
          width: '100%',
          padding: '1rem',
          fontSize: '1.1rem',
          fontWeight: 600,
          borderRadius: 12,
          border: '2px solid #4CAF50',
          background: '#fff',
          color: '#4CAF50',
          cursor: 'pointer',
          minHeight: 56,
        }}
      >
        🤝 Join an Existing Farm
      </button>
    </div>
  );
}
