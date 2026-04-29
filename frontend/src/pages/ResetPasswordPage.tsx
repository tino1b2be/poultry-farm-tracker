import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

interface LocationState {
  email?: string;
}

export default function ResetPasswordPage() {
  const { confirmPassword } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as LocationState | null)?.email ?? '';

  const [email, setEmail] = useState(prefill);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!/[A-Z]/.test(password)) {
      setError('Password must contain at least one uppercase letter.');
      return;
    }
    if (!/[a-z]/.test(password)) {
      setError('Password must contain at least one lowercase letter.');
      return;
    }
    if (!/[0-9]/.test(password)) {
      setError('Password must contain at least one number.');
      return;
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      setError('Password must contain at least one symbol (e.g. ! @ # $).');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPassword(email, code.trim(), password);
      setSuccess('Password reset successful. Redirecting to sign in…');
      setTimeout(() => navigate('/login', { replace: true }), 1500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not reset password. Please try again.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.75rem',
    fontSize: '1rem',
    borderRadius: 8,
    border: '1px solid #ccc',
    boxSizing: 'border-box',
    minHeight: 44,
  };

  return (
    <div style={{ maxWidth: 400, margin: '0 auto', padding: '2rem 1rem' }}>
      <h1 style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
        🐔 Poultry Farm Tracker
      </h1>
      <h2 style={{ textAlign: 'center', fontWeight: 'normal', marginBottom: '1rem' }}>
        Reset Password
      </h2>
      <p style={{ textAlign: 'center', color: '#666', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
        Enter the code from your email and choose a new password.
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
          {success}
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
            style={inputStyle}
          />
        </div>

        <div style={{ marginBottom: '1rem' }}>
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
            style={inputStyle}
          />
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="password" style={{ display: 'block', marginBottom: 4 }}>
            New Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={inputStyle}
          />
          <div style={{ fontSize: '0.78rem', color: '#888', marginTop: 4 }}>
            Must be 8+ characters with uppercase, lowercase, number, and symbol.
          </div>
        </div>

        <div style={{ marginBottom: '1.5rem' }}>
          <label htmlFor="confirmPassword" style={{ display: 'block', marginBottom: 4 }}>
            Confirm New Password
          </label>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            style={inputStyle}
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
          {submitting ? 'Resetting…' : 'Reset Password'}
        </button>
      </form>

      <p style={{ textAlign: 'center', marginTop: '1rem', fontSize: '0.9rem' }}>
        Didn't get a code?{' '}
        <Link to="/forgot-password" style={{ color: '#4CAF50' }}>
          Request a new one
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
