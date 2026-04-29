import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { FarmProvider } from './contexts/FarmContext';
import { BatchProvider } from './contexts/BatchContext';
import { HouseProvider } from './contexts/HouseContext';
import { setTokenGetter } from './api/client';
import AppShell from './components/AppShell';

// Eagerly loaded — needed on first paint
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import FarmChoicePage from './pages/FarmChoicePage';

// Lazy-loaded routes for bundle splitting
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const FarmOnboardingWizard = lazy(() => import('./pages/FarmOnboardingWizard'));
const JoinFarmPage = lazy(() => import('./pages/JoinFarmPage'));
const DailyEntryPage = lazy(() => import('./pages/DailyEntryPage'));
const FeedPurchasePage = lazy(() => import('./pages/FeedPurchasePage'));
const BirdSalesPage = lazy(() => import('./pages/BirdSalesPage'));
const EggSalesPage = lazy(() => import('./pages/EggSalesPage'));
const ExpensePage = lazy(() => import('./pages/ExpensePage'));
const VaccinationPage = lazy(() => import('./pages/VaccinationPage'));
const MortalityPage = lazy(() => import('./pages/MortalityPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const HomeUsePage = lazy(() => import('./pages/HomeUsePage'));
const MenuPage = lazy(() => import('./pages/MenuPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const BatchListPage = lazy(() => import('./pages/BatchListPage'));
const TeamManagementPage = lazy(() => import('./pages/TeamManagementPage'));
const HouseListPage = lazy(() => import('./pages/HouseListPage'));
const HouseDashboardPage = lazy(() => import('./pages/HouseDashboardPage'));
const BirdAdditionPage = lazy(() => import('./pages/BirdAdditionPage'));
const HouseDailyEntryPage = lazy(() => import('./pages/HouseDailyEntryPage'));

/** Lightweight loading fallback for lazy routes */
function LazyFallback() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}>
      <p style={{ fontSize: '1rem', color: '#666' }}>Loading…</p>
    </div>
  );
}

/** Wire the API client token getter to AuthContext */
function TokenBridge({ children }: { children: ReactNode }) {
  const { getIdToken } = useAuth();
  useEffect(() => {
    setTokenGetter(getIdToken);
  }, [getIdToken]);
  return <>{children}</>;
}

/** Redirect authenticated users away from auth pages */
function PublicRoute({ children }: { children: ReactNode }) {
  const { user, farm, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (user && farm) return <Navigate to="/dashboard" replace />;
  if (user && !farm) return <Navigate to="/choose" replace />;
  return <>{children}</>;
}

/** Require authentication — redirect to login if no session */
function PrivateRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login?expired=1" replace />;
  return <>{children}</>;
}

/** Require authentication + farm association */
function FarmRoute() {
  const { user, farm, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login?expired=1" replace />;
  if (!farm) return <Navigate to="/choose" replace />;
  return (
    <FarmProvider>
      <BatchProvider>
        <HouseProvider>
          <Outlet />
        </HouseProvider>
      </BatchProvider>
    </FarmProvider>
  );
}

function LoadingScreen() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
      <p style={{ fontSize: '1.1rem', color: '#666' }}>Loading…</p>
    </div>
  );
}

function PlaceholderPage({ title }: { title: string }) {
  return (
    <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
      <h1>{title}</h1>
      <p>Coming soon.</p>
    </div>
  );
}

/** Root redirect — decides where to send the user */
function RootRedirect() {
  const { user, farm, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!farm) return <Navigate to="/choose" replace />;
  return <Navigate to="/dashboard" replace />;
}

function AppRoutes() {
  return (
    <Suspense fallback={<LazyFallback />}>
      <Routes>
        <Route path="/" element={<RootRedirect />} />

        {/* Public auth routes */}
        <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
        <Route path="/signup" element={<PublicRoute><SignupPage /></PublicRoute>} />
        <Route path="/verify" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Authenticated but no farm yet */}
        <Route path="/choose" element={<PrivateRoute><FarmChoicePage /></PrivateRoute>} />

        {/* Farm onboarding & join */}
        <Route path="/onboard" element={<PrivateRoute><FarmOnboardingWizard /></PrivateRoute>} />
        <Route path="/join" element={<PrivateRoute><JoinFarmPage /></PrivateRoute>} />
        <Route path="/join/:code" element={<PrivateRoute><JoinFarmPage /></PrivateRoute>} />

        {/* Authenticated + farm routes wrapped in AppShell */}
        <Route element={<FarmRoute />}>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/daily" element={<DailyEntryPage />} />
            <Route path="/feed" element={<FeedPurchasePage />} />
            <Route path="/bird-sales" element={<BirdSalesPage />} />
            <Route path="/egg-sales" element={<EggSalesPage />} />
            <Route path="/expenses" element={<ExpensePage />} />
            <Route path="/vaccinations" element={<VaccinationPage />} />
            <Route path="/mortality" element={<MortalityPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/home-use" element={<HomeUsePage />} />
            <Route path="/menu" element={<MenuPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/batches" element={<BatchListPage />} />
            <Route path="/houses" element={<HouseListPage />} />
            <Route path="/houses/:houseId/dashboard" element={<HouseDashboardPage />} />
            <Route path="/bird-additions" element={<BirdAdditionPage />} />
            <Route path="/house-daily" element={<HouseDailyEntryPage />} />
            <Route path="/team" element={<TeamManagementPage />} />
            <Route path="/settings" element={<PlaceholderPage title="⚙️ Settings" />} />
          </Route>
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <TokenBridge>
          <AppRoutes />
        </TokenBridge>
      </AuthProvider>
    </BrowserRouter>
  );
}
