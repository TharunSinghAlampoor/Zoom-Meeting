import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { LoadingSpinner } from './StatusAlerts';

export function AdminRoute({ children }) {
  const { user, isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingSpinner label="Verifying administrator privileges..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!user?.isAdmin) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div
          role="alert"
          className="rounded-2xl border p-8 text-center shadow-lg"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderColor: 'var(--border)',
            color: 'var(--fg-primary)',
          }}
        >
          <p className="text-sm font-bold uppercase tracking-wider" style={{ color: 'var(--danger)' }}>
            403 &middot; Forbidden
          </p>
          <h1 className="mt-2 text-2xl font-bold">Administrator Access Required</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--fg-secondary)' }}>
            Your account does not have administrator permissions to view the admin dashboard.
          </p>
          <Link to="/home" className="zm-btn-primary mt-6 inline-flex px-5 py-2.5 text-sm">
            Return to Home
          </Link>
        </div>
      </div>
    );
  }

  return children || <Outlet />;
}
