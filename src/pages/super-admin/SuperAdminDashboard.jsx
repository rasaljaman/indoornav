import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogOut, Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandMark';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';

function badgeStyle(type) {
  const norm = (type || '').toLowerCase();
  if (norm.includes('hospital')) {
    return 'bg-light-secondary-container text-light-on-secondary-container';
  }
  if (norm.includes('college')) {
    return 'bg-light-on-primary-container text-light-primary';
  }
  return 'bg-light-surface-container text-light-on-surface-variant';
}

export default function SuperAdminDashboard() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [organizations, setOrganizations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Create Org Sheet/Modal state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formData, setFormData] = useState({ name: '', type: 'college', slug: '' });
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  // Invite Admin Sheet/Modal state
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [invitingOrgId, setInvitingOrgId] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);

  useEffect(() => {
    loadOrganizations();
  }, []);

  async function loadOrganizations() {
    try {
      const { data, error } = await supabase
        .from('organizations')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setOrganizations(data || []);
    } catch (err) {
      console.error('Error loading organizations:', err);
    } finally {
      setLoading(false);
    }
  }

  function generateSlug(name) {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .trim();
  }

  function handleNameChange(name) {
    setFormData((prev) => ({
      ...prev,
      name,
      slug: generateSlug(name),
    }));
  }

  async function handleCreateOrg(e) {
    e.preventDefault();
    setFormError('');
    setFormLoading(true);

    try {
      if (!formData.name.trim()) throw new Error('Name is required');
      if (!formData.slug.trim()) throw new Error('Slug is required');

      const { error } = await supabase.from('organizations').insert({
        name: formData.name.trim(),
        type: formData.type,
        slug: formData.slug.trim(),
      });

      if (error) {
        if (error.code === '23505') throw new Error('Slug already taken');
        throw error;
      }

      setFormData({ name: '', type: 'college', slug: '' });
      setShowCreateForm(false);
      await loadOrganizations();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setFormLoading(false);
    }
  }

  async function handleDeleteOrg(orgId, orgName) {
    if (!window.confirm(`Delete "${orgName}" and ALL its data? This cannot be undone.`)) return;

    try {
      const { error } = await supabase.from('organizations').delete().eq('id', orgId);
      if (error) throw error;
      await loadOrganizations();
    } catch (err) {
      console.error('Error deleting organization:', err);
      alert('Failed to delete organization: ' + err.message);
    }
  }

  async function handleInviteAdmin(e) {
    e.preventDefault();
    if (!invitingOrgId) {
      setInviteError('Please choose an organization.');
      return;
    }
    setInviteError('');
    setInviteLoading(true);

    try {
      const { error: rpcError } = await supabase.rpc('create_org_admin_user', {
        p_email: inviteEmail.trim(),
        p_password: invitePassword,
        p_org_id: invitingOrgId,
      });

      if (rpcError) {
        const { data: authData, error: authError } = await supabase.auth.signUp({
          email: inviteEmail.trim(),
          password: invitePassword,
        });

        if (authError) throw authError;

        if (!authData?.user) {
          throw new Error('User creation failed or requires email confirmation.');
        }

        const { error: adminError } = await supabase.from('admins').insert({
          org_id: invitingOrgId,
          email: inviteEmail.trim(),
          role: 'org_admin',
          auth_id: authData.user.id,
        });

        if (adminError) throw adminError;
      }

      alert(`Org Admin created successfully for ${inviteEmail}!`);
      setInviteModalOpen(false);
      setInvitingOrgId('');
      setInviteEmail('');
      setInvitePassword('');
      await loadOrganizations();
    } catch (err) {
      setInviteError(err.message);
    } finally {
      setInviteLoading(false);
    }
  }

  function openInviteModal(orgId = '') {
    setInvitingOrgId(orgId || organizations[0]?.id || '');
    setInviteError('');
    setInviteModalOpen(true);
  }

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/');
    } catch (err) {
      console.error('Sign out error:', err);
    }
  }

  const q = searchQuery.trim().toLowerCase();
  const filteredOrgs = organizations.filter(
    (org) =>
      !q ||
      (org.name || '').toLowerCase().includes(q) ||
      (org.slug || '').toLowerCase().includes(q) ||
      (org.type || '').toLowerCase().includes(q),
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center">
        <span className="text-sm text-light-on-surface-variant animate-pulse">
          Loading Super Admin…
        </span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface font-body flex flex-col">
      {/* Minimalist Super Admin Header */}
      <header className="sticky top-0 z-30 bg-light-surface/95 backdrop-blur border-b border-light-outline-variant px-4 py-2">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2 min-h-[44px]" aria-label="IndoorNav Home">
            <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
            <div className="flex flex-col leading-none">
              <span className="font-headline text-base font-bold text-light-on-surface">
                IndoorNav
              </span>
              <span className="font-label text-[11px] font-semibold text-light-secondary">
                Super Admin
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(true);
                setFormError('');
              }}
              className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-full bg-light-primary text-white hover:bg-light-primary-container font-label text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus size={16} aria-hidden="true" />
              <span>Organization</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign Out"
              title="Sign Out"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-full bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
            >
              <LogOut size={15} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-5 flex flex-col gap-5">
        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            ['Organizations', organizations.length],
            ['Colleges', organizations.filter((o) => o.type === 'college').length],
            ['Hospitals', organizations.filter((o) => o.type === 'hospital').length],
            ['Malls', organizations.filter((o) => o.type === 'mall').length],
          ].map(([label, value]) => (
            <div
              key={label}
              className="px-3.5 py-2.5 rounded-2xl bg-light-surface-container-low border border-light-outline-variant flex items-baseline justify-between gap-2"
            >
              <span className="text-xs text-light-on-surface-variant font-medium">{label}</span>
              <strong className="font-headline text-lg font-bold text-light-on-surface tabular-nums">
                {value}
              </strong>
            </div>
          ))}
        </div>

        {/* Search / Filter Bar */}
        <form
          role="search"
          onSubmit={(e) => e.preventDefault()}
          className="flex items-center gap-2 w-full min-h-[46px] px-4 rounded-full bg-white border border-light-outline-variant focus-within:border-light-primary"
        >
          <Search size={17} className="text-light-on-surface-variant shrink-0" aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter organizations"
            placeholder="Filter organizations or slugs…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent border-0 focus:outline-none focus:ring-0 p-0 text-sm text-light-on-surface placeholder:text-light-outline"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear filter"
              className="text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
            >
              <X size={16} />
            </button>
          )}
        </form>

        {/* Organizations Section Header */}
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-headline text-lg font-bold text-light-on-surface">
            Organizations ({filteredOrgs.length})
          </h1>
          <button
            type="button"
            disabled={!organizations.length}
            onClick={() => openInviteModal()}
            className="inline-flex items-center gap-1.5 font-label text-xs font-semibold text-light-primary hover:underline disabled:opacity-45 cursor-pointer"
          >
            <UserPlus size={15} />
            <span>Invite Org Admin</span>
          </button>
        </div>

        {/* Organizations List */}
        {filteredOrgs.length === 0 ? (
          <div className="rounded-2xl bg-white border border-light-outline-variant p-10 text-center text-sm text-light-on-surface-variant">
            {searchQuery
              ? 'No organizations match your search.'
              : 'No organizations yet. Tap + Organization above to create your first one.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pb-8">
            {filteredOrgs.map((org) => (
              <article
                key={org.id}
                className="p-4 rounded-2xl bg-white border border-light-outline-variant flex flex-col gap-3 hover:border-light-outline transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <h2 className="font-headline text-[17px] font-semibold text-light-on-surface truncate">
                      {org.name}
                    </h2>
                    <span className="font-mono text-xs text-light-on-surface-variant">
                      /{org.slug}
                    </span>
                  </div>
                  <span
                    className={`font-label text-[11px] font-semibold px-2.5 py-0.5 rounded-full capitalize shrink-0 ${badgeStyle(org.type)}`}
                  >
                    {org.type || 'Other'}
                  </span>
                </div>

                <p className="text-xs text-light-on-surface-variant">
                  Created {new Date(org.created_at).toLocaleDateString()}
                </p>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-light-outline-variant">
                  <div className="flex items-center gap-2">
                    <Link
                      to={`/admin?org=${org.id}`}
                      className="inline-flex items-center justify-center min-h-[38px] px-3.5 rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-xs font-semibold transition-colors"
                    >
                      Open Map Studio
                    </Link>
                    <button
                      type="button"
                      onClick={() => openInviteModal(org.id)}
                      className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary font-label text-xs font-semibold text-light-on-surface cursor-pointer"
                    >
                      + Admin
                    </button>
                  </div>

                  <button
                    type="button"
                    aria-label={`Delete ${org.name}`}
                    title={`Delete ${org.name}`}
                    onClick={() => handleDeleteOrg(org.id, org.name)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-error-container hover:text-light-error transition-colors cursor-pointer"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {/* CREATE ORGANIZATION MODAL / BOTTOM SHEET */}
      {showCreateForm && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-light-outline-variant p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-base font-bold text-light-on-surface">
                Create Organization
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowCreateForm(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-light-surface-container-low cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-light-error-container text-light-on-error-container px-3.5 py-2.5 text-xs font-medium">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreateOrg} className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  Organization Name
                </span>
                <input
                  id="org-name"
                  type="text"
                  required
                  placeholder="AKNM Polytechnic"
                  value={formData.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  Category Type
                </span>
                <select
                  id="org-type"
                  value={formData.type}
                  onChange={(e) => setFormData((prev) => ({ ...prev, type: e.target.value }))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm focus:border-light-primary focus:outline-none"
                >
                  <option value="college">College</option>
                  <option value="hospital">Hospital</option>
                  <option value="mall">Mall</option>
                  <option value="office">Office</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  URL Slug
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-light-on-surface-variant shrink-0">/</span>
                  <input
                    id="org-slug"
                    type="text"
                    required
                    placeholder="aknm-polytechnic"
                    value={formData.slug}
                    onChange={(e) => setFormData((prev) => ({ ...prev, slug: e.target.value }))}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant font-mono text-sm focus:border-light-primary focus:outline-none"
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={formLoading}
                className="w-full min-h-[46px] rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-sm font-semibold transition-colors disabled:opacity-60 mt-1 cursor-pointer"
              >
                {formLoading ? 'Creating…' : 'Create Organization'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* INVITE ORG ADMIN MODAL / BOTTOM SHEET */}
      {inviteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-light-outline-variant p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-base font-bold text-light-on-surface">
                Invite Org Admin
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setInviteModalOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-light-surface-container-low cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {inviteError && (
              <div className="rounded-xl bg-light-error-container text-light-on-error-container px-3.5 py-2.5 text-xs font-medium">
                {inviteError}
              </div>
            )}

            <form onSubmit={handleInviteAdmin} className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  Organization
                </span>
                <select
                  value={invitingOrgId}
                  onChange={(e) => setInvitingOrgId(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm focus:border-light-primary focus:outline-none"
                >
                  <option value="" disabled>
                    Select an organization
                  </option>
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} (/{org.slug})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  Admin Email
                </span>
                <input
                  id="invite-email"
                  type="email"
                  required
                  placeholder="facilities@organization.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  Initial Password
                </span>
                <div className="relative flex items-center">
                  <input
                    id="invite-password"
                    type={showInvitePassword ? 'text' : 'password'}
                    required
                    placeholder="Temporary password"
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    className="w-full min-h-[44px] pl-3.5 pr-12 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm focus:border-light-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showInvitePassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowInvitePassword((v) => !v)}
                    className="absolute right-1.5 w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer"
                  >
                    {showInvitePassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                disabled={inviteLoading}
                className="w-full min-h-[46px] rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-sm font-semibold transition-colors disabled:opacity-60 mt-1 cursor-pointer"
              >
                {inviteLoading ? 'Creating Account…' : 'Create Admin Account'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
