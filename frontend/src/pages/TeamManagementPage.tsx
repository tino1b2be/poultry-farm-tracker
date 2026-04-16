import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { apiClient } from '../api/client';

interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: string;
  joinDate: string;
}

interface InviteResult {
  inviteCode: string;
  inviteLink: string;
  expiresAt: string;
  role: string;
}

export default function TeamManagementPage() {
  const { farm, user } = useAuth();
  const role = farm?.role ?? 'viewer';

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Invite modal state
  const [showInvite, setShowInvite] = useState(false);
  const [inviteRole, setInviteRole] = useState<'operator' | 'viewer'>('operator');
  const [inviteResult, setInviteResult] = useState<InviteResult | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchTeam = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await apiClient<{ members: TeamMember[] }>('/farms/team');
      setMembers(data.members || []);
    } catch {
      setError('Failed to load team.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchTeam(); }, []);

  const handleInvite = async () => {
    setInviteLoading(true);
    try {
      const { data } = await apiClient<InviteResult>('/farms/invites', {
        method: 'POST',
        body: { role: inviteRole },
      });
      setInviteResult(data);
    } catch {
      alert('Failed to generate invite.');
    } finally {
      setInviteLoading(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleShare = async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Farm Invite', text });
      } catch { /* user cancelled */ }
    } else {
      handleCopy(text);
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await apiClient(`/farms/team/${userId}`, { method: 'PUT', body: { role: newRole } });
      await fetchTeam();
    } catch (e: unknown) {
      alert((e as { message?: string })?.message || 'Failed to change role.');
    }
  };

  const handleRemove = async (userId: string, name: string) => {
    if (!confirm(`Remove ${name} from the farm? This revokes their access immediately.`)) return;
    try {
      await apiClient(`/farms/team/${userId}`, { method: 'DELETE' });
      await fetchTeam();
    } catch (e: unknown) {
      alert((e as { message?: string })?.message || 'Failed to remove member.');
    }
  };

  if (role !== 'owner') {
    return (
      <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
        <h1 style={{ fontSize: '1.25rem' }}>👥 Team</h1>
        <p style={{ color: '#888' }}>Only the farm owner can manage the team.</p>
      </div>
    );
  }

  const btnStyle: React.CSSProperties = { minHeight: 44, padding: '0.4rem 0.75rem', borderRadius: 8, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontSize: '0.85rem' };

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 0.75rem' }}>👥 Team Management</h1>

      <button
        onClick={() => { setShowInvite(true); setInviteResult(null); }}
        style={{ width: '100%', minHeight: 44, marginBottom: '0.75rem', borderRadius: 8, border: 'none', background: '#4caf50', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '1rem' }}
      >
        + Invite Member
      </button>

      {/* Invite Modal */}
      {showInvite && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: '1.25rem', width: '100%', maxWidth: 360 }}>
            <h2 style={{ fontSize: '1.1rem', margin: '0 0 0.75rem' }}>Invite Team Member</h2>

            {!inviteResult ? (
              <>
                <label style={{ display: 'block', marginBottom: 12, fontSize: '0.9rem' }}>
                  Role
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'operator' | 'viewer')} style={{ width: '100%', minHeight: 44, padding: '0.5rem', borderRadius: 8, border: '1px solid #ccc', fontSize: '1rem', marginTop: 4 }}>
                    <option value="operator">Operator — can enter data and view reports</option>
                    <option value="viewer">Viewer — read-only access</option>
                  </select>
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => setShowInvite(false)} style={{ ...btnStyle, flex: 1 }}>Cancel</button>
                  <button onClick={handleInvite} disabled={inviteLoading} style={{ ...btnStyle, flex: 1, background: '#2196f3', color: '#fff', border: 'none', fontWeight: 600, opacity: inviteLoading ? 0.6 : 1 }}>
                    {inviteLoading ? 'Generating…' : 'Generate Code'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ background: '#f5f5f5', borderRadius: 8, padding: '0.75rem', textAlign: 'center', marginBottom: 12 }}>
                  <div style={{ fontSize: '0.8rem', color: '#888', marginBottom: 4 }}>Invite Code</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, letterSpacing: 2 }}>{inviteResult.inviteCode}</div>
                  <div style={{ fontSize: '0.75rem', color: '#888', marginTop: 4 }}>
                    Role: {inviteResult.role} · Expires: {new Date(inviteResult.expiresAt).toLocaleDateString()}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <button onClick={() => handleCopy(inviteResult.inviteCode)} style={{ ...btnStyle, flex: 1 }}>
                    {copied ? '✅ Copied!' : '📋 Copy Code'}
                  </button>
                  <button onClick={() => handleShare(`Join my farm! Use invite code: ${inviteResult.inviteCode}\n${inviteResult.inviteLink}`)} style={{ ...btnStyle, flex: 1 }}>
                    📤 Share
                  </button>
                </div>
                <div style={{ fontSize: '0.8rem', color: '#888', wordBreak: 'break-all', marginBottom: 12 }}>
                  Link: {inviteResult.inviteLink}
                </div>
                <button onClick={() => setShowInvite(false)} style={{ ...btnStyle, width: '100%' }}>Done</button>
              </>
            )}
          </div>
        </div>
      )}

      {loading && <div style={{ textAlign: 'center', color: '#666' }}>Loading team…</div>}
      {error && <div style={{ color: '#d32f2f', textAlign: 'center' }}>{error}</div>}

      {!loading && members.map((m) => {
        const isOwner = m.role === 'owner';
        const isSelf = m.userId === user?.userId;
        return (
          <div key={m.userId} style={{ background: '#fff', borderRadius: 10, padding: '0.75rem', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{m.name || m.email}</div>
                <div style={{ fontSize: '0.8rem', color: '#888' }}>{m.email}</div>
                <div style={{ fontSize: '0.8rem', color: '#888' }}>
                  {m.role.charAt(0).toUpperCase() + m.role.slice(1)} · Joined {new Date(m.joinDate).toLocaleDateString()}
                </div>
              </div>
              {isOwner && <span style={{ fontSize: '0.75rem', background: '#e3f2fd', color: '#2196f3', padding: '2px 8px', borderRadius: 4 }}>Owner</span>}
            </div>
            {!isOwner && !isSelf && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <select
                  value={m.role}
                  onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                  aria-label={`Change role for ${m.name || m.email}`}
                  style={{ flex: 1, minHeight: 44, padding: '0.5rem', borderRadius: 8, border: '1px solid #ccc', fontSize: '0.9rem' }}
                >
                  <option value="operator">Operator</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  onClick={() => handleRemove(m.userId, m.name || m.email)}
                  aria-label={`Remove ${m.name || m.email}`}
                  style={{ minHeight: 44, padding: '0 0.75rem', borderRadius: 8, border: '1px solid #d32f2f', background: '#fff', color: '#d32f2f', cursor: 'pointer', fontSize: '0.85rem' }}
                >
                  Remove
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
