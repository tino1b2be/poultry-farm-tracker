import { Outlet } from 'react-router-dom';
import BottomNav from './BottomNav';
import { useFarm } from '../contexts/FarmContext';

export default function AppShell() {
  const { farm } = useFarm();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      {/* Page header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 900,
          background: '#2e7d32',
          color: '#fff',
          padding: '12px 16px',
          fontSize: '1rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <span>🐔</span>
        <span>{farm?.name || 'Poultry Farm Tracker'}</span>
      </header>

      {/* Content area — padded for bottom nav */}
      <main style={{ flex: 1, paddingBottom: 64 }}>
        <Outlet />
      </main>

      <BottomNav />
    </div>
  );
}
