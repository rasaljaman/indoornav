import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { signIn, isSuperAdmin, isOrgAdmin, isAuthenticated } = useAuth();

  // If already logged in, redirect
  if (isAuthenticated && !loading) {
    if (isSuperAdmin) {
      return <Navigate to="/super-admin" replace />;
    }
    if (isOrgAdmin) {
      return <Navigate to="/admin" replace />;
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await signIn(email, password);
      // Auth state change listener in useAuth will update the state
      // and the redirect logic above will fire on re-render
    } catch (err) {
      setError(err.message || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <header>
          <span className="symbol"><KeyRound size={21} /></span>
          <h1>Admin Login</h1>
          <p>Sign in to manage your organization’s maps.</p>
        </header>
        {error && <p role="alert">{error}</p>}
        <form onSubmit={handleSubmit}>
          <div>
            <label className="input-label" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="input-field"
              placeholder="admin@organization.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>

          <div>
            <label className="input-label" htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              className="input-field"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </div>

          <button
            type="submit"
            className="btn-primary"
            disabled={loading}
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
        <footer>
          <Link to="/auth/reset">Forgot password?</Link>
          <p>Here to find a place? <Link to="/">Browse maps</Link></p>
        </footer>
      </section>
    </main>
  );
}
