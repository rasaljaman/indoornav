import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function Navbar() {
  const { isAuthenticated, isSuperAdmin, isOrgAdmin, signOut, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Do not render top global navbar on full-screen editor or print layouts
  if (location.pathname.includes('/editor') || location.pathname.includes('/print-qrs')) {
    return null;
  }

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/');
    } catch (err) {
      console.error('Sign out error:', err);
    }
  }

  return (
    <nav className="site-nav" aria-label="Main navigation">
      <div className="nav-inner">
        <Link to="/" className="brand"><img src="/favicon.svg" alt="" />IndoorNav</Link>
        <div className="nav-actions">
          {!loading && (isAuthenticated ? (
            <>
              {isSuperAdmin && <Link to="/super-admin" className="nav-link">Super Admin</Link>}
              {isOrgAdmin && <Link to="/admin" className="nav-link">Dashboard</Link>}
              <button onClick={handleSignOut} className="btn-secondary">Sign Out</button>
            </>
          ) : <Link to="/login" className="btn-secondary">Admin Login</Link>)}
        </div>
      </div>
    </nav>
  );
}
