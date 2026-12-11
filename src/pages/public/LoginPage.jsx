import { Eye, EyeOff, Lock, Mail, Map as MapIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BrandLogo } from '../../components/ui/BrandMark';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { orgSlug } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { signIn, isSuperAdmin, isOrgAdmin, isAuthenticated, orgId, loading: checking } = useAuth();

  const [org, setOrg] = useState(null);
  const [missing, setMissing] = useState(false);
  const [orgsList, setOrgsList] = useState([]);
  const [roleTab, setRoleTab] = useState(() =>
    orgSlug || searchParams.get('role') === 'org' ? 'org' : 'super'
  );

  // Keep roleTab synchronized when route changes
  useEffect(() => {
    if (orgSlug) {
      setRoleTab('org');
    } else if (searchParams.get('role') === 'org') {
      setRoleTab('org');
    } else {
      setRoleTab('super');
    }
  }, [orgSlug, searchParams]);

  // Load target organization when /:orgSlug/admin/login is visited
  useEffect(() => {
    let active = true;
    setMissing(false);
    if (orgSlug) {
      supabase
        .from('organizations')
        .select('id, name, slug')
        .eq('slug', orgSlug)
        .maybeSingle()
        .then(({ data }) => {
          if (active) {
            setOrg(data);
            setMissing(!data);
          }
        });
    } else {
      setOrg(null);
    }
    return () => {
      active = false;
    };
  }, [orgSlug]);

  // Load organization directory when switching to Org Admin on generic /login
  useEffect(() => {
    if (orgSlug || roleTab !== 'org' || orgsList.length > 0) return;
    let active = true;
    supabase
      .from('organizations')
      .select('id, name, slug')
      .order('name')
      .then(({ data }) => {
        if (active && data) setOrgsList(data);
      });
    return () => {
      active = false;
    };
  }, [orgSlug, roleTab, orgsList.length]);

  const activeOrg = orgSlug ? org : null;

  if (orgSlug && org?.slug !== orgSlug) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface font-body px-4 py-6 flex flex-col justify-between max-w-md mx-auto">
        <Header />
        <main className="my-auto py-8 text-center">
          <div className="rounded-2xl bg-white border border-light-outline-variant p-6 text-sm text-light-on-surface-variant">
            {missing ? 'Organization unavailable.' : 'Loading organization…'}
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const allowed = roleTab === 'org'
    ? (activeOrg ? isOrgAdmin && orgId === activeOrg.id : isOrgAdmin)
    : isSuperAdmin;

  if (isAuthenticated && allowed && !checking && !loading) {
    return <Navigate to={roleTab === 'org' ? '/admin' : '/super-admin'} replace />;
  }

  const subtitle = roleTab === 'org'
    ? activeOrg
      ? `Sign in as administrator for ${activeOrg.name}.`
      : "Sign in to manage your organization's sites, floor plans, and QR anchors."
    : 'Platform administration for provisioning organizations and inviting org admins.';

  const resetUrl = activeOrg
    ? `/auth/reset?org=${encodeURIComponent(activeOrg.id)}&slug=${encodeURIComponent(activeOrg.slug)}`
    : roleTab === 'super'
      ? '/auth/reset?role=super_admin'
      : '/auth/reset';

  function handleRoleSwitch(nextRole) {
    setError('');
    if (nextRole === 'super') {
      if (orgSlug) navigate('/super-admin/login');
      else setRoleTab('super');
    } else {
      setRoleTab('org');
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err.message || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface font-body">
      <div className="min-h-screen max-w-[440px] mx-auto px-4 py-6 flex flex-col justify-between">
        <Header />

        <main className="my-auto py-6 flex flex-col gap-6">
          {/* Segmented Role Switcher + Heading */}
          <div className="flex flex-col gap-4">
            <div
              className="grid grid-cols-2 p-1 rounded-full bg-light-surface-container border border-light-outline-variant"
              role="tablist"
              aria-label="Admin role"
            >
              <button
                type="button"
                role="tab"
                aria-selected={roleTab === 'org'}
                onClick={() => handleRoleSwitch('org')}
                className={`min-h-[40px] rounded-full font-label text-xs font-semibold transition-colors cursor-pointer ${
                  roleTab === 'org'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                Org Admin Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={roleTab === 'super'}
                onClick={() => handleRoleSwitch('super')}
                className={`min-h-[40px] rounded-full font-label text-xs font-semibold transition-colors cursor-pointer ${
                  roleTab === 'super'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                Super Admin Login
              </button>
            </div>

            <div className="flex flex-col gap-1">
              {activeOrg && (
                <span className="inline-flex items-center self-start px-3 py-0.5 rounded-full bg-light-on-primary-container text-light-primary font-label text-[11px] font-semibold">
                  {activeOrg.name}
                </span>
              )}
              <h1 className="font-headline text-2xl font-bold text-light-on-surface tracking-tight">
                {activeOrg ? `${activeOrg.name} Admin` : 'Welcome back'}
              </h1>
              <p className="font-body text-sm text-light-on-surface-variant text-pretty">
                {subtitle}
              </p>
            </div>
          </div>

          {/* Optional Organization Quick-Jump when Org Admin selected on generic /login */}
          {!orgSlug && roleTab === 'org' && orgsList.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-light-on-surface">
                Organization (optional)
              </span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) navigate(`/${e.target.value}/admin/login`);
                }}
                className="w-full min-h-[46px] px-3 rounded-xl bg-white text-light-on-surface border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary text-sm"
              >
                <option value="">All organizations (sign in directly below)</option>
                {orgsList.map((o) => (
                  <option key={o.id} value={o.slug}>
                    {o.name} (/{o.slug})
                  </option>
                ))}
              </select>
            </label>
          )}

          {isAuthenticated && !allowed && !checking && !loading && (
            <div
              role="status"
              className="rounded-xl bg-light-secondary-container text-light-on-secondary-container px-4 py-3 text-sm font-medium"
            >
              Your current account does not have access here. Sign in with the assigned admin email.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-light-error-container text-light-on-error-container px-4 py-3 text-sm font-medium"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-light-on-surface">Email</span>
              <div className="relative flex items-center">
                <Mail
                  size={17}
                  className="absolute left-3.5 text-light-on-surface-variant pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="email"
                  type="email"
                  required
                  inputMode="email"
                  autoComplete="email"
                  placeholder={roleTab === 'super' ? 'superadmin@indoornav.app' : 'admin@organization.com'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[48px] pl-10 pr-4 py-2 rounded-xl bg-white text-light-on-surface placeholder:text-light-outline border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none text-sm"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-light-on-surface">Password</span>
              <div className="relative flex items-center">
                <Lock
                  size={17}
                  className="absolute left-3.5 text-light-on-surface-variant pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[48px] pl-10 pr-12 py-2 rounded-xl bg-white text-light-on-surface placeholder:text-light-outline border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>

            <div className="flex justify-end">
              <Link
                to={resetUrl}
                className="font-label text-xs font-semibold text-light-primary hover:underline py-1"
              >
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-6 py-2.5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
        </main>

        <Footer />
      </div>
    </div>
  );
}

function Header() {
  return (
    <header className="flex items-center justify-between">
      <Link to="/" className="flex items-center gap-2 min-h-[44px]" aria-label="IndoorNav Home">
        <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
        <span className="font-headline text-[20px] font-semibold text-light-on-surface tracking-tight">
          IndoorNav
        </span>
      </Link>
    </header>
  );
}

function Footer() {
  return (
    <footer className="pt-4 border-t border-light-outline-variant flex justify-center">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 min-h-[44px] px-4 text-light-primary font-label text-sm font-semibold hover:underline"
      >
        <MapIcon size={17} aria-hidden="true" />
        <span>Browse maps</span>
      </Link>
    </footer>
  );
}
