import {
  Accessibility,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  Layers,
  LogOut,
  QrCode,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../../components/ui/BrandMark';
import { useAuth } from '../../hooks/useAuth';
import { listDownloadedOrganizations } from '../../lib/offlineCache';
import { supabase } from '../../lib/supabase';

const CATEGORIES = [
  { id: 'All', label: 'All' },
  { id: 'college', label: 'Colleges' },
  { id: 'hospital', label: 'Hospitals' },
  { id: 'mall', label: 'Malls' },
  { id: 'office', label: 'Offices' },
];

const FEATURE_CARDS = [
  {
    icon: QrCode,
    tone: 'text-light-primary',
    title: 'QR navigation',
    description: 'Instant floor & room lock from wall anchors.',
  },
  {
    icon: Layers,
    tone: 'text-light-secondary',
    title: 'Multi-floor',
    description: 'Seamless outdoor-to-indoor level routing.',
  },
  {
    icon: Accessibility,
    tone: 'text-light-primary',
    title: 'Accessible routes',
    description: 'Compare stairs vs. step-free lift paths.',
  },
  {
    icon: Download,
    tone: 'text-light-secondary',
    title: 'Offline maps',
    description: 'Works reliably in basements & corridors.',
  },
];

const HOW_IT_WORKS = [
  {
    title: '1. Scan a QR anchor or pick a gate',
    description: 'Point your camera at any hallway QR marker to lock your exact floor and corridor without waiting for satellite GPS.',
  },
  {
    title: '2. Choose stairs or step-free lift',
    description: 'See both vertical routes side by side with walking time and distance, or toggle "Avoid stairs" for accessible routing.',
  },
  {
    title: '3. Follow your live walking dot',
    description: 'On-device motion dead-reckoning keeps your position updated as you walk, even offline.',
  },
];

function matchCategory(type, selected) {
  if (selected === 'All') return true;
  const norm = (type || '').toLowerCase();
  if (selected === 'other') {
    return !['college', 'hospital', 'mall', 'office'].some((c) => norm.includes(c));
  }
  return norm.includes(selected);
}

function getBadgeTone(type) {
  const norm = (type || '').toLowerCase();
  if (norm.includes('hospital')) {
    return 'bg-light-secondary-container text-light-on-secondary-container';
  }
  if (norm.includes('college') || norm.includes('campus') || norm.includes('school')) {
    return 'bg-light-on-primary-container text-light-primary';
  }
  return 'bg-light-surface-container text-light-on-surface-variant';
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { isAuthenticated, isSuperAdmin, isOrgAdmin, signOut } = useAuth();
  const [organizations, setOrganizations] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    loadOrganizations();
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function handleOutsideClick(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpen]);

  async function loadOrganizations() {
    try {
      if (!navigator.onLine) {
        setOrganizations(await listDownloadedOrganizations());
        return;
      }
      const { data, error } = await supabase
        .from('organizations')
        .select('id, name, type, slug')
        .order('name');

      if (error) throw error;
      setOrganizations(data || []);
    } catch (err) {
      console.warn('Could not load organizations:', err.message);
      setOrganizations(await listDownloadedOrganizations().catch(() => []));
    } finally {
      setLoadingOrgs(false);
    }
  }

  async function handleSignOut() {
    setMenuOpen(false);
    try {
      await signOut();
      navigate('/');
    } catch (err) {
      console.error('Sign out error:', err);
    }
  }

  const hasOtherCategory = organizations.some(
    (org) => !['college', 'hospital', 'mall', 'office'].some((c) => (org.type || '').toLowerCase().includes(c)),
  );
  const categories = hasOtherCategory
    ? [...CATEGORIES, { id: 'other', label: 'Other' }]
    : CATEGORIES;

  const filteredOrgs = organizations.filter((org) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (org.name || '').toLowerCase().includes(q) ||
      (org.type || '').toLowerCase().includes(q);
    return matchesSearch && matchCategory(org.type, selectedCategory);
  });

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface font-body flex flex-col">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 bg-light-surface/95 backdrop-blur border-b border-light-outline-variant px-4 py-2">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3 relative" ref={menuRef}>
          <Link to="/" className="flex items-center gap-2 min-h-[44px]" aria-label="IndoorNav Home">
            <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
            <span className="font-headline text-[20px] font-semibold text-light-on-surface tracking-tight">
              IndoorNav
            </span>
          </Link>

          <button
            type="button"
            aria-label="Open account menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full bg-white border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low transition-colors cursor-pointer"
          >
            <User size={17} className="text-light-primary" aria-hidden="true" />
            <span className="font-label text-xs font-semibold">
              {isAuthenticated ? 'Account' : 'Sign in'}
            </span>
          </button>

          {/* Collapsible Login / Account Drawer */}
          {menuOpen && (
            <div className="absolute top-14 right-0 z-40 w-64 rounded-2xl bg-white border border-light-outline-variant shadow-lg p-2 flex flex-col gap-1">
              {isAuthenticated ? (
                <>
                  {isSuperAdmin && (
                    <Link
                      to="/super-admin"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center justify-between min-h-[44px] px-3 rounded-xl hover:bg-light-surface-container-low transition-colors"
                    >
                      <span className="flex items-center gap-2.5 text-sm font-semibold text-light-on-surface">
                        <ShieldCheck size={18} className="text-light-secondary" aria-hidden="true" />
                        Super Admin
                      </span>
                      <ChevronRight size={16} className="text-light-on-surface-variant" aria-hidden="true" />
                    </Link>
                  )}
                  {isOrgAdmin && (
                    <Link
                      to="/admin"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center justify-between min-h-[44px] px-3 rounded-xl hover:bg-light-surface-container-low transition-colors"
                    >
                      <span className="flex items-center gap-2.5 text-sm font-semibold text-light-on-surface">
                        <Building2 size={18} className="text-light-primary" aria-hidden="true" />
                        Map Studio
                      </span>
                      <ChevronRight size={16} className="text-light-on-surface-variant" aria-hidden="true" />
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="flex items-center justify-between min-h-[44px] px-3 rounded-xl hover:bg-light-error-container/50 text-left transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 text-sm font-semibold text-light-error">
                      <LogOut size={18} aria-hidden="true" />
                      Sign Out
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login?role=org"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-between min-h-[44px] px-3 rounded-xl hover:bg-light-surface-container-low transition-colors"
                  >
                    <span className="flex items-center gap-2.5 text-sm font-semibold text-light-on-surface">
                      <Building2 size={18} className="text-light-primary" aria-hidden="true" />
                      Org Admin Login
                    </span>
                    <ChevronRight size={16} className="text-light-on-surface-variant" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/super-admin/login"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-between min-h-[44px] px-3 rounded-xl hover:bg-light-surface-container-low transition-colors"
                  >
                    <span className="flex items-center gap-2.5 text-sm font-semibold text-light-on-surface">
                      <ShieldCheck size={18} className="text-light-secondary" aria-hidden="true" />
                      Super Admin Login
                    </span>
                    <ChevronRight size={16} className="text-light-on-surface-variant" aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 flex flex-col gap-6 md:gap-8">
        {/* Hero Section */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-8 items-center">
          <div className="md:col-span-7 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <h1 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-bold tracking-tight text-light-on-surface text-balance">
                Navigate any indoor space.
              </h1>
              <p className="font-body text-sm md:text-base text-light-on-surface-variant text-pretty max-w-xl">
                Calm, step-by-step wayfinding across campuses, hospitals, malls, and multi-floor buildings—no GPS dead zones.
              </p>
            </div>

            {/* Isometric Floor-Plan Preview (Mobile stacked inside flow, Desktop right column) */}
            <div className="md:hidden rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-4 overflow-hidden">
              <IsometricIllustration />
            </div>

            {/* Pill Search Bar */}
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="flex items-center gap-2 w-full min-h-[48px] pl-4 pr-2 rounded-full bg-white border border-light-outline-variant shadow-sm focus-within:border-light-primary focus-within:ring-1 focus-within:ring-light-primary"
            >
              <Search size={19} className="text-light-on-surface-variant shrink-0" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search campus, hospital, mall"
                placeholder="Search campus, hospital, mall…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent border-0 focus:outline-none focus:ring-0 p-0 text-sm text-light-on-surface placeholder:text-light-outline"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant hover:bg-light-surface-container-low shrink-0 cursor-pointer"
                >
                  <X size={17} />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Jump to mapped venues"
                  title="Jump to mapped venues"
                  onClick={() => document.getElementById('organizations')?.scrollIntoView({ behavior: 'smooth' })}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-primary hover:bg-light-surface-container-low shrink-0 cursor-pointer"
                >
                  <QrCode size={19} />
                </button>
              )}
            </form>

            {/* Category Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5" role="tablist" aria-label="Venue categories">
              {categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`shrink-0 inline-flex items-center justify-center min-h-[36px] px-4 py-1 rounded-full font-label text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-white text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Desktop Isometric Floor-Plan Preview */}
          <div className="hidden md:block md:col-span-5 rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-5 overflow-hidden">
            <IsometricIllustration />
          </div>
        </section>

        {/* Venue & Organization Directory */}
        <section id="organizations" className="flex flex-col gap-3" aria-labelledby="directory-heading">
          <div className="flex items-center justify-between">
            <h2 id="directory-heading" className="font-headline text-[17px] font-semibold text-light-on-surface">
              Venue Directory
            </h2>
            <span className="font-body text-xs text-light-on-surface-variant tabular-nums">
              {loadingOrgs
                ? 'Loading…'
                : `${filteredOrgs.length} mapped ${filteredOrgs.length === 1 ? 'space' : 'spaces'}`}
            </span>
          </div>

          {loadingOrgs ? (
            <div className="rounded-2xl bg-white border border-light-outline-variant p-6 text-center text-sm text-light-on-surface-variant" role="status">
              Loading organizations…
            </div>
          ) : filteredOrgs.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredOrgs.map((org) => (
                <article
                  key={org.id}
                  className="p-4 rounded-2xl bg-white border border-light-outline-variant flex items-center justify-between gap-3 hover:border-light-outline transition-colors"
                >
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`font-label text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${getBadgeTone(org.type)}`}>
                        {org.type || 'Venue'}
                      </span>
                      <span className="font-mono text-[11px] text-light-on-surface-variant truncate">
                        /{org.slug}
                      </span>
                    </div>
                    <h3 className="font-headline text-[17px] font-semibold text-light-on-surface truncate">
                      {org.name}
                    </h3>
                  </div>

                  <Link
                    to={`/${org.slug}`}
                    className="shrink-0 inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-sm font-semibold transition-colors"
                  >
                    Open Map
                  </Link>
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-light-outline-variant p-6 text-center flex flex-col items-center gap-2" role="status">
              <p className="text-sm text-light-on-surface-variant">
                {searchQuery || selectedCategory !== 'All'
                  ? 'No organizations match your current filter.'
                  : 'No organizations are listed yet.'}
              </p>
              {(searchQuery || selectedCategory !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                  }}
                  className="btn-secondary min-h-[38px] text-xs"
                >
                  Reset filters
                </button>
              )}
            </div>
          )}
        </section>

        {/* Feature Highlight Grid */}
        <section className="flex flex-col gap-3">
          <h2 className="font-headline text-[17px] font-semibold text-light-on-surface">
            Built for real movement
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-stretch">
            {FEATURE_CARDS.map(({ icon: Icon, tone, title, description }) => (
              <div
                key={title}
                className="h-full p-4 rounded-2xl bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1.5"
              >
                <Icon size={20} className={tone} aria-hidden="true" />
                <h3 className="font-label text-sm font-semibold text-light-on-surface mt-0.5">
                  {title}
                </h3>
                <p className="font-body text-xs text-light-on-surface-variant leading-relaxed">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Accordion: How indoor maps work */}
        <section id="features" className="flex flex-col gap-3 pb-6">
          <h2 className="font-headline text-[17px] font-semibold text-light-on-surface">
            How indoor maps work
          </h2>
          <div className="rounded-2xl bg-white border border-light-outline-variant divide-y divide-light-outline-variant">
            {HOW_IT_WORKS.map((item, idx) => (
              <details key={item.title} className="group p-4" open={idx === 0}>
                <summary className="flex items-center justify-between gap-3 cursor-pointer list-none min-h-[28px]">
                  <span className="font-label text-sm font-semibold text-light-on-surface">
                    {item.title}
                  </span>
                  <ChevronDown
                    size={18}
                    className="text-light-on-surface-variant shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="font-body text-sm text-light-on-surface-variant mt-2.5 leading-relaxed">
                  {item.description}
                </p>
              </details>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function IsometricIllustration() {
  return (
    <svg viewBox="0 0 326 112" className="w-full h-auto" fill="none" aria-label="Isometric indoor floor plan illustration">
      <path d="M24 84 L163 22 L302 84 L163 106 Z" fill="#FFFFFF" stroke="#C6C8B8" strokeWidth="1.2" />
      <path d="M72 68 L163 28 L216 51 L125 91 Z" fill="#F4F4F1" stroke="#C6C8B8" strokeWidth="1" />
      <path d="M125 91 L216 51 L254 68 L163 102 Z" fill="#EEEEEB" stroke="#C6C8B8" strokeWidth="1" />
      <path d="M56 76 L112 62 L156 78 L218 48" stroke="#D1603D" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="56" cy="76" r="5" fill="#33450D" />
      <circle cx="56" cy="76" r="2" fill="#FFFFFF" />
      <path d="M218 32 C213.6 32 210 35.6 210 40 C210 46 218 54 218 54 C218 54 226 46 226 40 C226 35.6 222.4 32 218 32 Z" fill="#A23E1E" />
      <circle cx="218" cy="40" r="2.6" fill="#FFFFFF" />
      <rect x="236" y="18" width="68" height="22" rx="11" fill="#FFFFFF" stroke="#C6C8B8" />
      <text x="270" y="32" textAnchor="middle" fill="#33450D" fontFamily="Instrument Sans, sans-serif" fontSize="10" fontWeight="600">
        F2 · Lift
      </text>
    </svg>
  );
}
