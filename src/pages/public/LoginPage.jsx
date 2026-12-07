import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

import { supabase } from '../../lib/supabase';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { orgSlug } = useParams();
  const { signIn, isSuperAdmin, isOrgAdmin, isAuthenticated, orgId, loading: checking } = useAuth();
  const [org, setOrg] = useState(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    setMissing(false);
    if (orgSlug) supabase.from('organizations').select('id,name,slug').eq('slug', orgSlug).maybeSingle()
      .then(({ data }) => { if (active) { setOrg(data); setMissing(!data); } });
    return () => { active = false; };
  }, [orgSlug]);
  if (orgSlug && org?.slug !== orgSlug) return <main className="auth-page">{missing ? 'Organization unavailable.' : 'Loading organization…'}</main>;
  const allowed = orgSlug ? isOrgAdmin && orgId === org.id : isSuperAdmin;
  if (isAuthenticated && allowed && !checking && !loading) return <Navigate to={orgSlug ? '/admin' : '/super-admin'} replace />;
  const title = orgSlug ? org.name + ' · Org Admin Login' : 'Super Admin Login';
  const reset = orgSlug ? '/auth/reset?org=' + encodeURIComponent(org.id) + '&slug=' + encodeURIComponent(orgSlug) : '/auth/reset?role=super_admin';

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
          <h1>{title}</h1>
          <p>{orgSlug ? 'Use the admin email assigned to this organization.' : 'Use your platform Super Admin email.'}</p>
        </header>
        {isAuthenticated && !allowed && !checking && !loading && <p role="status">Your current account does not have access here. Sign in with the assigned admin email.</p>}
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
          <Link to={reset}>Forgot password?</Link>
          <p>Here to find a place? <Link to="/">Browse maps</Link></p>
        </footer>
      </section>
    </main>
  );
}
