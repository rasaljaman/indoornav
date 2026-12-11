import { Menu, User, Building2, ShieldCheck, ChevronRight } from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { BrandLogo } from './BrandMark';

/**
 * Fallback navigation bar for any route that does not render its own
 * dedicated header. Known app routes include bespoke Stitch headers.
 */
export default function Navbar() {
  const { isAuthenticated, isSuperAdmin, isOrgAdmin, signOut, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const p = location.pathname;

  // All first-class routes render dedicated headers matching the design system.
  const hasDedicatedHeader =
    p === '/' ||
    p === '/login' ||
    p === '/super-admin/login' ||
    p === '/auth/reset' ||
    p === '/admin' ||
    p === '/super-admin' ||
    p.endsWith('/admin/login') ||
    p.includes('/editor') ||
    p.includes('/print-qrs') ||
    p.startsWith('/v/') ||
    /^\/[^/]+\/?$/.test(p);

  if (hasDedicatedHeader) {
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

  const actions = !loading && (isAuthenticated ? (
    <>
      {isSuperAdmin && (
        <Link to="/super-admin" className="text-sm font-semibold text-light-on-surface hover:text-light-primary px-3 py-2 rounded-md">
          Super Admin
        </Link>
      )}
      {isOrgAdmin && (
        <Link to="/admin" className="text-sm font-semibold text-light-on-surface hover:text-light-primary px-3 py-2 rounded-md">
          Map Studio
        </Link>
      )}
      <button onClick={handleSignOut} className="btn-secondary min-h-[40px]">
        Sign Out
      </button>
    </>
  ) : (
    <>
      <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-semibold text-light-on-surface hover:text-light-primary px-3 py-2 rounded-md">
        <Building2 size={16} className="text-light-primary" />
        Org Admin
      </Link>
      <Link to="/super-admin/login" className="btn-secondary min-h-[40px]">
        <ShieldCheck size={16} className="text-light-secondary" />
        Super Admin
      </Link>
    </>
  ));

  return (
    <nav className="sticky top-0 z-30 bg-light-surface border-b border-light-outline-variant px-4 py-2" aria-label="Main navigation">
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2 min-h-[44px]" aria-label="IndoorNav Home">
          <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
          <span className="font-headline text-[20px] font-semibold text-light-on-surface tracking-tight">IndoorNav</span>
        </Link>
        <div className="hidden sm:flex items-center gap-2">{actions}</div>
        <details key={location.key} className="relative sm:hidden">
          <summary className="list-none inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-full bg-white border border-light-outline-variant text-light-on-surface cursor-pointer" aria-label="Navigation menu">
            <User size={16} className="text-light-primary" />
            <Menu size={16} />
          </summary>
          <div className="absolute right-0 top-12 z-40 w-60 rounded-2xl bg-white border border-light-outline-variant shadow-lg p-2 flex flex-col gap-1">
            <Link to="/" className="flex items-center justify-between min-h-[44px] px-3 rounded-xl hover:bg-light-surface-container-low text-sm font-semibold text-light-on-surface">
              Find a building
              <ChevronRight size={16} className="text-light-on-surface-variant" />
            </Link>
            {actions}
          </div>
        </details>
      </div>
    </nav>
  );
}
