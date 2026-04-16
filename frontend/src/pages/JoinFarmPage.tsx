import { useState, useEffect, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const API = import.meta.env.VITE_API_BASE_URL;

/* ── Shared styles ─────────────────────────────────────────── */
const container: React.CSSProperties = {
  maxWidth: 420,
  margin: '0 auto',
  padding: '2rem 1rem',
  textAlign: 'center',
};
const label: React.CSSProperties = { display: 'block', marginBottom: 4, fontWeight: 600, fontSize: '0.9rem', textAlign: 'left' };
const input: React.CSSProperties = {
  width: '100%',
  padding: '0.85rem',
  fontSize: '1.15rem',
  borderRadius: 8,
  border: '1px solid #ccc',
  boxSizing: 'border-box',
  minHeight: 48,
  textAlign: 'center',
  letterSpacing: 4,
  textTransform: 'uppercase',
};
const btnPrimary: React.CSSProperties = {
  width: '100%',
  padding: '0.85rem',
  fontSize: '1.05rem',
  fontWeight: 600,
  borderRadius: 12,
  border: 'none',
  background: '#4CAF50',
  color: '#fff',
  cursor: 'pointer',
  minHeight: 48,
  marginTop: '1rem',
};
const errorBox: React.CSSProperties = {
  background: '#fdecea',
  color: '#b71c1c',
  padding: '0.75rem',
  borderRadius: 8,
  marginBottom: '1rem',
  fontSize: '0.9rem',
};
const successBox: React.CSSProperties = {
  background: '#e8f5e9',
  color: '#2e7d32',
  padding: '0.75rem',
  borderRadius: 8,
  marginBottom: '1rem',
  fontSize: '0.9rem',
};
const linkBtn: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#4CAF50',
  cursor: 'pointer',
  fontSize: '0.9rem',
  textDecoration: 'underline',
  marginTop: '1.5rem',
};

export default function JoinFarmPage() {
  const navigate = useNavigate();
  const { code: urlCode } = useParams<{ code?: string }>();
  const { getIdToken, setFarm } = useAuth();

  const [inviteCode, setInviteCode] = useState(urlCode ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  /* If we arrived via deep-link (/join/:code), auto-submit */
  useEffect(() => {
    if (urlCode && urlCode.trim().length > 0) {
      submitCode(urlCode.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCode]);

  async function submitCode(code: string) {
    setError('');
    setSuccess('');

    if (!code.trim()) {
      setError('Please enter an invite code.');
      return;
    }

    setSubmitting(true);
    try {
      const token = await getIdToken();
      if (!token) {
        setError('Session expired. Please log in again.');
        setSubmitting(false);
        return;
      }

      const res = await fetch(`${API}/farms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ inviteCode: code.trim().toUpperCase() }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 404 || res.status === 400) {
          throw new Error(body.message || 'Invalid or expired invite code. Please check and try again.');
        }
        if (res.status === 410) {
          throw new Error(body.message || 'This invite code has already been used.');
        }
        throw new Error(body.message || 'Failed to join farm. Please try again.');
      }

      const data = await res.json();
      setFarm({ farmId: data.farmId, name: data.farmName ?? data.name ?? 'Farm', role: data.role ?? 'operator' });
      setSuccess('Successfully joined the farm! Redirecting…');

      /* Req 2.7 — redirect to daily entry after join */
      setTimeout(() => navigate('/daily', { replace: true }), 1200);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitCode(inviteCode);
  }

  return (
    <div style={container}>
      <h1 style={{ marginBottom: '0.25rem' }}>🤝 Join a Farm</h1>
      <p style={{ color: '#666', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
        Enter the invite code shared by the farm owner.
      </p>

      {error && <div style={errorBox}>{error}</div>}
      {success && <div style={successBox}>{success}</div>}

      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: '0.5rem', textAlign: 'left' }}>
          <label style={label} htmlFor="inviteCode">Invite Code</label>
          <input
            id="inviteCode"
            style={input}
            value={inviteCode}
            onChange={e => setInviteCode(e.target.value)}
            placeholder="e.g. AB12CD34"
            maxLength={12}
            autoFocus={!urlCode}
            disabled={submitting}
          />
        </div>

        <button type="submit" style={btnPrimary} disabled={submitting || !inviteCode.trim()}>
          {submitting ? 'Joining…' : 'Join Farm'}
        </button>
      </form>

      <button style={linkBtn} onClick={() => navigate('/choose')}>
        ← Back to options
      </button>
    </div>
  );
}
