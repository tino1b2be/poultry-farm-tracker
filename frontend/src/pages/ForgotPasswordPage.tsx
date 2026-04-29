import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function ForgotPasswordPage() {
  const { forgotPassword } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await forgotPassword(email);
      // Go to the reset page with the email pre-filled
      navigate('/reset-password', { state: { email } });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not send reset code. Please try again.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: '0 auto', padding: '2rem 1rem' }}>
      <h1 style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
        🐔 Poultry Farm Tracker
      </h1>
      <h2 style={{ textAlign: 'center', fontWeight: 'normal', marginBottom: '1rem' }}>
        Forgot Password
      </h2>
      <p style={{ textAlign: 'center', color: '#666', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
        Enter your email and we'll send a verification code.
      </p>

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
        <div style={{ marginBottom: '1.5rem' }}>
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
          {submitting ? 'Sending code…' : 'Send Verification Code'}
        </button>
      </form>

      <p style={{ textAlign: 'center', marginTop: '1rem', fontSize: '0.9rem' }}>
        Already have a code?{' '}
        <Link to="/reset-password" style={{ color: '#4CAF50' }}>
          Enter it here
        </Link>
      </p>
      <p style={{ textAlign: 'center', marginTop: '0.5rem', fontSize: '0.9rem' }}>
        <Link to="/login" style={{ color: '#4CAF50' }}>
          Back to Sign In
        </Link>
      </p>
    </div>
  );
}
