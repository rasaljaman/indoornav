import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

/**
 * ProtectedRoute — wraps routes that require authentication.
 *
 * @param {string} requiredRole - 'super_admin' | 'org_admin' | undefined (any authenticated user)
 * @param {ReactNode} children - the page component to render if authorized
 */
export default function ProtectedRoute({ requiredRole, children }) {
  const { isAuthenticated, profile, loading } = useAuth();

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        color: 'var(--color-text-secondary)',
        fontSize: '1rem',
      }}>
        <div className="animate-pulse-slow">Loading...</div>
      </div>
    );
  }

  const login = requiredRole === 'super_admin' ? '/super-admin/login' : '/';
  if (!isAuthenticated) return <Navigate to={login} replace />;

  const canManageOrganization = requiredRole === 'org_admin' && profile?.role === 'super_admin';
  if (requiredRole && profile?.role !== requiredRole && !canManageOrganization) {
    return <Navigate to={login} replace />;
  }

  return children;
}
