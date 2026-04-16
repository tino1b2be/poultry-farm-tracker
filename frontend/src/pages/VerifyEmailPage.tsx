import { useState, type FormEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function VerifyEmailPage() {
  const { confirmSignUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const emailFromState = (location.state as { email?: string })?.email ?? '';

  const [email, setEmail] = useState(emailFromState);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await confirmSignUp(email, code);
      setSuccess(true);
      // Redirect to login after short delay
      setTimeout(() => navigate('/login', { replace: true }), 1500);
    } catch (err: any) {
      setError(err?.message || 'Verification failed. Please check your code and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: '0 auto', padding: '2rem 1rem' }}>
      <h1 style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
        🐔 Poultry Farm Tracker
      </h1>
      <h2 style={{ textAlign: 'center', fontWeight: 'normal', marginBottom: '0.5rem' }}>
        Verify Your Email
      </h2>
      <p style={{ textAlign: 'center', color: '#666', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
        We sent a verification code to your email. Enter it below.
      </p>

      {success && (
        <div
          role="status"
          style={{
            background: '#d4edda',
            border: '1px solid #c3e6cb',
            borderRadius: 8,
            padding: '0.75rem',
            marginBottom: '1rem',
            color: '#155724',
            fontSize: '0.9rem',
          }}
        >
          Email verified! Redirecting to sign in…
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

      {!success && (
        <form onSubmit={handleSubmit}>
          {!emailFromState && (
            <div style={{ marginBottom: '1rem' }}>
              <label htmlFor="email" style={{ display: 'block', marginBottom: 4 }}>
                Email
              </label>
              <input
                id="email"
                type="email"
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
          )}

          <div style={{ marginBottom: '1.5rem' }}>
            <label htmlFor="code" style={{ display: 'block', marginBottom: 4 }}>
              Verification Code
            </label>
            <input
              id="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Enter 6-digit code"
              style={{
                width: '100%',
                padding: '0.75rem',
                fontSize: '1.25rem',
                borderRadius: 8,
                border: '1px solid #ccc',
                boxSizing: 'border-box',
                textAlign: 'center',
                letterSpacing: '0.3em',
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
            {submitting ? 'Verifying…' : 'Verify Email'}
          </button>
        </form>
      )}
    </div>
  );
}
