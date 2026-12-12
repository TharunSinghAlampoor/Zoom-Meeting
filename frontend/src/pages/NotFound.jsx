import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export function NotFound() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-md flex-col items-center justify-center px-4 text-center">
      <p className="text-6xl font-extrabold text-blue-600 dark:text-blue-400">404</p>
      <h1 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">Page not found</h1>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        The page you requested does not exist or may have moved.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          to={isAuthenticated ? '/home' : '/login'}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          {isAuthenticated ? 'Go to Home' : 'Sign in'}
        </Link>
        <Link
          to="/join"
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Join a Meeting
        </Link>
      </div>
    </div>
  );
}
