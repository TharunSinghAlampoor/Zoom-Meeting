import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AdminRoute } from './components/AdminRoute';
import { AppShell } from './components/layout/AppShell';
import { Navbar } from './components/Navbar';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoadingSpinner } from './components/StatusAlerts';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { useAuth } from './hooks/useAuth';
import { AdminDashboard } from './pages/AdminDashboard';
import { ChatPage } from './pages/ChatPage';
import { HomePage } from './pages/HomePage';
import { HubPage } from './pages/HubPage';
import { Join } from './pages/Join';
import { LoginPage } from './pages/LoginPage';
import { OAuthCallbackPage } from './pages/OAuthCallbackPage';
import { SabhaIntroPage } from './pages/SabhaIntroPage';
import { MeetingPage } from './pages/MeetingPage';
import { MeetingsPage } from './pages/MeetingsPage';
import { NotFound } from './pages/NotFound';
import { PublicBookingPage } from './pages/PublicBookingPage';
import { RegisterPage } from './pages/RegisterPage';
import { Schedule } from './pages/Schedule';
import { SchedulerPage } from './pages/SchedulerPage';

const WORKPLACE_PATHS = ['/home', '/meetings', '/chat', '/scheduler', '/hub'];
const PUBLIC_ANIMATED_PATHS = ['/', '/login', '/register', '/oauth/callback'];

function isPublicBookingRoute(pathname) {
  return pathname.startsWith('/book/');
}

function GuestOnlyRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F5F5F7] text-[#1D1D1F]">
        <LoadingSpinner label="Loading workspace..." />
      </div>
    );
  }
  return isAuthenticated ? <Navigate to="/home" replace /> : children;
}

function WorkplaceJoinRoute() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F7F8FA] text-[#111827]">
        <LoadingSpinner label="Loading workspace..." light />
      </div>
    );
  }
  return isAuthenticated ? (
    <AppShell>
      <Join />
    </AppShell>
  ) : (
    <Join />
  );
}

function WorkplaceOutlet() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function AppLayout() {
  const location = useLocation();
  const isMeetingRoute = location.pathname.startsWith('/meeting/');
  const isWorkplaceRoute = WORKPLACE_PATHS.some(
    (path) => location.pathname === path || location.pathname.startsWith(`${path}/`)
  );
  const isPublicAnimatedRoute = PUBLIC_ANIMATED_PATHS.includes(location.pathname);
  const isJoinRoute = location.pathname === '/join';
  const isBookRoute = isPublicBookingRoute(location.pathname);

  const routesNode = (
    <Routes>
      <Route
        path="/"
        element={
          <GuestOnlyRoute>
            <SabhaIntroPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/login"
        element={
          <GuestOnlyRoute>
            <LoginPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnlyRoute>
            <RegisterPage />
          </GuestOnlyRoute>
        }
      />
      <Route path="/oauth/callback" element={<OAuthCallbackPage />} />

      {/* Sabha Workplace Protected Shell */}
      <Route
        element={
          <ProtectedRoute>
            <WorkplaceOutlet />
          </ProtectedRoute>
        }
      >
        <Route path="/home" element={<HomePage />} />
        <Route path="/meetings" element={<MeetingsPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/scheduler" element={<SchedulerPage />} />
        <Route path="/hub" element={<HubPage />} />
      </Route>

      {/* Redirect legacy /dashboard route to Sabha Workplace Home */}
      <Route path="/dashboard" element={<Navigate to="/home" replace />} />
      <Route
        path="/schedule"
        element={
          <ProtectedRoute>
            <Schedule />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminDashboard />
          </AdminRoute>
        }
      />
      <Route path="/join" element={<WorkplaceJoinRoute />} />
      <Route path="/book/:slug" element={<PublicBookingPage />} />
      <Route path="/meeting/:code" element={<MeetingPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );

  if (isWorkplaceRoute || isMeetingRoute || isPublicAnimatedRoute || isJoinRoute || isBookRoute) {
    return routesNode;
  }

  return (
    <div
      className="min-h-screen"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--fg-primary)' }}
    >
      <Navbar />
      <main>{routesNode}</main>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <AppLayout />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
