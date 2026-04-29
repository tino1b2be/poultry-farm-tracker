import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionExpired = searchParams.get('expired') === '1';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await signIn(email, password);
      // Routing will handle redirect based on farm association
      navigate('/', { replace: true });
    } catch {
      // Req 1.3: generic message — don't reveal which field is wrong
      setError('Incorrect email or password. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: '0 auto', padding: '2rem 1rem' }}>
      <h1 style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
        🐔 Poultry Farm Tracker
      </h1>
      <h2 style={{ textAlign: 'center', fontWeight: 'normal', marginBottom: '1.5rem' }}>
        Sign In
      </h2>

      {sessionExpired && (
        <div
          role="alert"
          style={{
            background: '#fff3cd',
            border: '1px solid #ffc107',
            borderRadius: 8,
            padding: '0.75rem',
            marginBottom: '1rem',
            fontSize: '0.9rem',
          }}
        >
          Your session has expired. Please sign in again.
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            background: '#f8d7da',
            border: '1px solid #f5c6cb',
            borderRadius: 8,
            padding: '0.75rem',
            marginBottom: '1rem',
            color: '#721c24',
            fontSize: '0.9rem',
          }}
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="email" style={{ display: 'block', marginBottom: 4 }}>
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              width: '100%',
              padding: '0.75rem',
              fontSize: '1rem',
              borderRadius: 8,
              border: '1px solid #ccc',
              boxSizing: 'border-box',
              minHeight: 44,
            }}
          />
        </div>

        <div style={{ marginBottom: '1.5rem' }}>
          <label htmlFor="password" style={{ display: 'block', marginBottom: 4 }}>
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{
              width: '100%',
              padding: '0.75rem',
              fontSize: '1rem',
              borderRadius: 8,
              border: '1px solid #ccc',
              boxSizing: 'border-box',
              minHeight: 44,
            }}
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          style={{
            width: '100%',
            padding: '0.75rem',
            fontSize: '1rem',
            fontWeight: 600,
            borderRadius: 8,
            border: 'none',
            background: '#4CAF50',
            color: '#fff',
            cursor: submitting ? 'not-allowed' : 'pointer',
            opacity: submitting ? 0.7 : 1,
            minHeight: 44,
          }}
        >
          {submitting ? 'Signing in…' : 'Sign In'}
        </button>
      </form>

      <p style={{ textAlign: 'center', marginTop: '1rem', fontSize: '0.9rem' }}>
        <Link to="/forgot-password" style={{ color: '#4CAF50' }}>
          Forgot password?
        </Link>
      </p>

      <p style={{ textAlign: 'center', marginTop: '1.5rem', fontSize: '0.9rem' }}>
        Don't have an account?{' '}
        <Link to="/signup" style={{ color: '#4CAF50' }}>
          Sign Up
        </Link>
      </p>
    </div>
  );
}
