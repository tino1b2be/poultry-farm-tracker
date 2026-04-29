import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useBatch } from '../contexts/BatchContext';

interface MenuItem {
  label: string;
  icon: string;
  path: string;
  roles: Array<'owner' | 'operator' | 'viewer'>;
  /** Hide if farm has no broiler batches */
  broilerOnly?: boolean;
  /** Hide if farm has no layer houses */
  layerOnly?: boolean;
}

interface MenuGroup {
  title: string;
  items: MenuItem[];
}

const menuGroups: MenuGroup[] = [
  {
    title: "Money In",
    items: [
      { label: 'Bird Sales', icon: '🐔', path: '/bird-sales', roles: ['owner', 'operator'], broilerOnly: true },
      { label: 'Egg Sales', icon: '🥚', path: '/egg-sales', roles: ['owner', 'operator'], layerOnly: true },
    ],
  },
  {
    title: "Money Out",
    items: [
      { label: 'Feed Purchase', icon: '🌾', path: '/feed', roles: ['owner', 'operator'] },
      { label: 'Expenses', icon: '💰', path: '/expenses', roles: ['owner', 'operator'] },
    ],
  },
  {
    title: "Farm Records",
    items: [
      { label: 'Vaccination', icon: '💉', path: '/vaccinations', roles: ['owner', 'operator'] },
      { label: 'Mortality Details', icon: '📋', path: '/mortality', roles: ['owner', 'operator'] },
      { label: 'Inventory', icon: '📦', path: '/inventory', roles: ['owner', 'operator'] },
      { label: 'Home Use', icon: '🏠', path: '/home-use', roles: ['owner', 'operator'] },
    ],
  },
  {
    title: "Reports & Admin",
    items: [
      { label: 'Reports', icon: '📄', path: '/reports', roles: ['owner', 'operator', 'viewer'] },
      { label: 'My Flocks (Broilers)', icon: '🐣', path: '/batches', roles: ['owner', 'operator', 'viewer'] },
      { label: 'Houses (Layers)', icon: '🏘️', path: '/houses', roles: ['owner', 'operator', 'viewer'], layerOnly: true },
      { label: 'Add Birds to House', icon: '➕', path: '/bird-additions', roles: ['owner', 'operator'], layerOnly: true },
      { label: 'Team', icon: '👥', path: '/team', roles: ['owner'] },
    ],
  },
];

export default function MenuPage() {
  const navigate = useNavigate();
  const { farm, signOut } = useAuth();
  const { batches } = useBatch();
  const role = (farm?.role ?? 'viewer') as 'owner' | 'operator' | 'viewer';

  const hasBroilers = batches.some((b) => b.flockType === 'broiler' && b.status === 'active');
  // Houses are always shown — a farmer should always be able to navigate to their houses
  // regardless of whether they have active layer batches
  const hasLayers = true;

  const isVisible = (item: MenuItem): boolean => {
    if (!item.roles.includes(role)) return false;
    if (item.broilerOnly && !hasBroilers) return false;
    if (item.layerOnly && !hasLayers) return false;
    return true;
  };

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 1rem' }}>Menu</h1>

      {menuGroups.map((group) => {
        const visibleItems = group.items.filter(isVisible);
        if (visibleItems.length === 0) return null;
        return (
          <div key={group.title} style={{ marginBottom: '1.25rem' }}>
            <div style={{
              fontSize: '0.72rem', fontWeight: 700, color: '#999',
              textTransform: 'uppercase', letterSpacing: '0.08em',
              padding: '0 0.25rem', marginBottom: '0.25rem',
            }}>
              {group.title}
            </div>
            <div style={{ background: '#fff', borderRadius: 10, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.07)' }}>
              {visibleItems.map((item, idx) => (
                <button
                  key={item.path}
                  onClick={() => navigate(item.path)}
                  aria-label={item.label}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.75rem',
                    width: '100%', minHeight: 52, padding: '0.75rem 1rem',
                    border: 'none',
                    borderBottom: idx < visibleItems.length - 1 ? '1px solid #f0f0f0' : 'none',
                    background: 'transparent', cursor: 'pointer',
                    fontSize: '1rem', textAlign: 'left', color: '#222',
                  }}
                >
                  <span style={{ fontSize: '1.3rem', width: 28, textAlign: 'center' }}>
                    {item.icon}
                  </span>
                  <span style={{ flex: 1 }}>{item.label}</span>
                  <span style={{ color: '#ccc', fontSize: '1rem' }}>›</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}

      {/* Sign Out — at the very bottom, clearly separated */}
      <div style={{ marginTop: '0.5rem' }}>
        <div style={{ height: 1, background: '#eee', marginBottom: '1rem' }} />
        <button
          onClick={signOut}
          aria-label="Sign Out"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: '100%', minHeight: 48, padding: '0.75rem',
            border: '1px solid #d32f2f', borderRadius: 10,
            background: '#fff', color: '#d32f2f',
            fontSize: '1rem', fontWeight: 600, cursor: 'pointer',
          }}
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}
