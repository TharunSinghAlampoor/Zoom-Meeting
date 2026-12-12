import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { ZoomLogo } from './common/ZoomLogo';

function navLinkStyle(isActive) {
  return {
    backgroundColor: isActive ? 'var(--accent-muted)' : 'transparent',
    color: isActive ? 'var(--accent)' : 'var(--fg-secondary)',
  };
}

export function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    navigate('/login');
  };

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur"
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Link
          to={isAuthenticated ? '/home' : '/join'}
          aria-label="Sabha Home"
          className="inline-flex items-center px-1 py-0.5 transition hover:opacity-90"
        >
          <ZoomLogo
            variant="horizontal-dark"
            decorative
            emblemClassName="h-11 w-auto sm:h-12"
            wordmarkSizeClass="text-[22px]"
            taglineSizeClass="text-[8.5px]"
          />
        </Link>

        {/* Desktop navigation */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-2 md:flex">
          {isAuthenticated && (
            <>
              <NavLink
                to="/home"
                className="rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-[#2D2D2D]"
                style={({ isActive }) => navLinkStyle(isActive)}
              >
                Home
              </NavLink>
              <NavLink
                to="/schedule"
                className="rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-[#2D2D2D]"
                style={({ isActive }) => navLinkStyle(isActive)}
              >
                Schedule
              </NavLink>
              {user?.isAdmin && (
                <NavLink
                  to="/admin"
                  className="rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-[#2D2D2D]"
                  style={({ isActive }) => navLinkStyle(isActive)}
                >
                  Admin
                </NavLink>
              )}
            </>
          )}
          <NavLink
            to="/join"
            className="rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-[#2D2D2D]"
            style={({ isActive }) => navLinkStyle(isActive)}
          >
            Join Meeting
          </NavLink>
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {isAuthenticated ? (
            <>
              <div className="text-right">
                <p className="text-sm font-medium" style={{ color: 'var(--fg-primary)' }}>
                  {user?.name}
                </p>
                <p className="text-xs" style={{ color: 'var(--fg-secondary)' }}>
                  {user?.email}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="zm-btn-secondary px-3 py-1.5 text-sm"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-[#2D2D2D]"
                style={{ color: 'var(--fg-primary)' }}
              >
                Sign in
              </Link>
              <Link to="/register" className="zm-btn-primary px-3.5 py-2 text-sm">
                Sign up
              </Link>
            </>
          )}
        </div>

        {/* Mobile menu button */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="zm-btn-secondary p-2"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              {menuOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          className="border-t px-4 py-3 md:hidden"
          style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
        >
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {isAuthenticated && (
              <>
                <NavLink
                  to="/home"
                  className="rounded-lg px-3 py-2 text-sm font-medium"
                  style={({ isActive }) => navLinkStyle(isActive)}
                  onClick={() => setMenuOpen(false)}
                >
                  Home
                </NavLink>
                <NavLink
                  to="/schedule"
                  className="rounded-lg px-3 py-2 text-sm font-medium"
                  style={({ isActive }) => navLinkStyle(isActive)}
                  onClick={() => setMenuOpen(false)}
                >
                  Schedule
                </NavLink>
                {user?.isAdmin && (
                  <NavLink
                    to="/admin"
                    className="rounded-lg px-3 py-2 text-sm font-medium"
                    style={({ isActive }) => navLinkStyle(isActive)}
                    onClick={() => setMenuOpen(false)}
                  >
                    Admin
                  </NavLink>
                )}
              </>
            )}
            <NavLink
              to="/join"
              className="rounded-lg px-3 py-2 text-sm font-medium"
              style={({ isActive }) => navLinkStyle(isActive)}
              onClick={() => setMenuOpen(false)}
            >
              Join Meeting
            </NavLink>
          </nav>

          <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            {isAuthenticated ? (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--fg-primary)' }}>
                    {user?.name}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--fg-secondary)' }}>
                    {user?.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="zm-btn-secondary px-3 py-1.5 text-sm"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="zm-btn-secondary flex-1 py-2 text-sm"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMenuOpen(false)}
                  className="zm-btn-primary flex-1 py-2 text-sm"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
