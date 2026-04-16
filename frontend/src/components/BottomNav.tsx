import { useLocation, useNavigate } from 'react-router-dom';

const tabs = [
  { label: 'Daily Entry', icon: '📝', path: '/daily' },
  { label: 'Dashboard', icon: '📊', path: '/dashboard' },
  { label: 'Menu', icon: '☰', path: '/menu' },
] as const;

export default function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <nav
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        display: 'flex',
        justifyContent: 'space-around',
        alignItems: 'center',
        height: 56,
        background: '#fff',
        borderTop: '1px solid #e0e0e0',
        zIndex: 1000,
      }}
    >
      {tabs.map((tab) => {
        const isActive = location.pathname.startsWith(tab.path);
        return (
          <button
            key={tab.path}
            onClick={() => navigate(tab.path)}
            aria-label={tab.label}
            aria-current={isActive ? 'page' : undefined}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              flex: 1,
              minWidth: 44,
              minHeight: 44,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: isActive ? '#2e7d32' : '#757575',
              fontWeight: isActive ? 600 : 400,
              fontSize: '0.7rem',
              gap: 2,
              padding: 0,
            }}
          >
            <span style={{ fontSize: '1.4rem' }}>{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
