import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

interface MenuItem {
  label: string;
  icon: string;
  path: string;
  /** Which roles can see this item */
  roles: Array<'owner' | 'operator' | 'viewer'>;
}

const menuItems: MenuItem[] = [
  { label: 'Feed Purchase', icon: '🌾', path: '/feed', roles: ['owner', 'operator'] },
  { label: 'Bird Sales', icon: '🐔', path: '/bird-sales', roles: ['owner', 'operator'] },
  { label: 'Egg Sales', icon: '🥚', path: '/egg-sales', roles: ['owner', 'operator'] },
  { label: 'Expenses', icon: '💰', path: '/expenses', roles: ['owner', 'operator'] },
  { label: 'Vaccination', icon: '💉', path: '/vaccinations', roles: ['owner', 'operator'] },
  { label: 'Mortality', icon: '📋', path: '/mortality', roles: ['owner', 'operator'] },
  { label: 'Inventory', icon: '📦', path: '/inventory', roles: ['owner', 'operator'] },
  { label: 'Home Use', icon: '🏠', path: '/home-use', roles: ['owner', 'operator'] },
  { label: 'Reports', icon: '📄', path: '/reports', roles: ['owner', 'operator', 'viewer'] },
  { label: 'Batches (Broilers)', icon: '🐣', path: '/batches', roles: ['owner', 'operator', 'viewer'] },
  { label: 'Houses (Layers)', icon: '🏘️', path: '/houses', roles: ['owner', 'operator', 'viewer'] },
  { label: 'Add Birds to House', icon: '➕', path: '/bird-additions', roles: ['owner', 'operator'] },
  { label: 'House Daily Log', icon: '📅', path: '/house-daily', roles: ['owner', 'operator'] },
  { label: 'Team', icon: '👥', path: '/team', roles: ['owner'] },
  { label: 'Settings', icon: '⚙️', path: '/settings', roles: ['owner'] },
];

export default function MenuPage() {
  const navigate = useNavigate();
  const { farm, signOut } = useAuth();
  const role = farm?.role ?? 'viewer';

  const visibleItems = menuItems.filter((item) => item.roles.includes(role));

  return (
    <div style={{ padding: '1rem', paddingBottom: '5rem' }}>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 1rem' }}>Menu</h1>

      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {visibleItems.map((item) => (
          <li key={item.path}>
            <button
              onClick={() => navigate(item.path)}
              aria-label={item.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                width: '100%',
                minHeight: 44,
                padding: '0.75rem 0.5rem',
                border: 'none',
                borderBottom: '1px solid #eee',
                background: 'transparent',
                cursor: 'pointer',
                fontSize: '1rem',
                textAlign: 'left',
                color: '#222',
              }}
            >
              <span style={{ fontSize: '1.3rem', width: 28, textAlign: 'center' }}>
                {item.icon}
              </span>
              <span>{item.label}</span>
            </button>
          </li>
        ))}
      </ul>

      <button
        onClick={signOut}
        aria-label="Sign Out"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          minHeight: 44,
          marginTop: '1.5rem',
          padding: '0.75rem',
          border: '1px solid #d32f2f',
          borderRadius: 8,
          background: '#fff',
          color: '#d32f2f',
          fontSize: '1rem',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        Sign Out
      </button>
    </div>
  );
}
