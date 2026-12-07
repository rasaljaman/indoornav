import OrganizationIcon from '../../components/ui/OrganizationIcon';
import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export default function SuperAdminDashboard() {
  const [organizations, setOrganizations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formData, setFormData] = useState({ name: '', type: 'college', slug: '' });
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  // Invite Admin state
  const [invitingOrgId, setInvitingOrgId] = useState(null);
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
    setFormData(prev => ({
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

      const { error } = await supabase
        .from('organizations')
        .insert({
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
      const { error } = await supabase
        .from('organizations')
        .delete()
        .eq('id', orgId);
      if (error) throw error;
      await loadOrganizations();
    } catch (err) {
      console.error('Error deleting organization:', err);
      alert('Failed to delete organization: ' + err.message);
    }
  }

  async function handleInviteAdmin(e) {
    e.preventDefault();
    setInviteError('');
    setInviteLoading(true);

    try {
      // Use database RPC to create admin immediately and avoid email rate limits
      const { error: rpcError } = await supabase.rpc('create_org_admin_user', {
        p_email: inviteEmail.trim(),
        p_password: invitePassword,
        p_org_id: invitingOrgId,
      });

      if (rpcError) {
        // Fallback to client signup if RPC fails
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
      setInvitingOrgId(null);
      setInviteEmail('');
      setInvitePassword('');
      await loadOrganizations();
    } catch (err) {
      setInviteError(err.message);
    } finally {
      setInviteLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="page-container" style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 'calc(100vh - 64px)',
      }}>
        <div className="animate-pulse-slow" style={{ color: 'var(--color-text-secondary)' }}>
          Loading...
        </div>
      </div>
    );
  }

  return (
    <main className="page-container manage">
      <header>
        <h1>Super Admin</h1>
        <p>Manage organizations, maps, and admin access.</p>
      </header>
      <div className="org-counts">
        {[
          ['Organizations', organizations.length],
          ['Colleges', organizations.filter(o => o.type === 'college').length],
          ['Hospitals', organizations.filter(o => o.type === 'hospital').length],
          ['Malls', organizations.filter(o => o.type === 'mall').length],
        ].map(([label, value]) => <span key={label}><strong>{value}</strong> {label}</span>)}
      </div>
      <div className="section-heading">
        <h2>Organizations</h2>
        <button
          className="btn-primary"
          style={{ padding: '8px 20px', fontSize: '0.85rem' }}
          onClick={() => setShowCreateForm(!showCreateForm)}
        >
          {showCreateForm ? 'Cancel' : '+ New Organization'}
        </button>
      </div>

      {/* Create Form */}
      {showCreateForm && (
        <div className="surface-card" style={{ padding: '24px', marginBottom: '20px' }}>
          <h3 style={{ fontWeight: 600, marginBottom: '16px' }}>Create New Organization</h3>

          {formError && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              color: 'var(--color-error)',
              fontSize: '0.85rem',
              marginBottom: '16px',
            }}>
              {formError}
            </div>
          )}

          <form onSubmit={handleCreateOrg}>
            <div className="form-pair">
              <div>
                <label className="input-label" htmlFor="org-name">Organization Name</label>
                <input id="org-name"
                  type="text"
                  className="input-field"
                  placeholder="AKNM Polytechnic"
                  value={formData.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="input-label" htmlFor="org-type">Type</label>
                <select id="org-type"
                  className="input-field"
                  value={formData.type}
                  onChange={(e) => setFormData(prev => ({ ...prev, type: e.target.value }))}
                >
                  <option value="college">College</option>
                  <option value="hospital">Hospital</option>
                  <option value="mall">Mall</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label className="input-label" htmlFor="org-slug">URL Slug</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ color: 'var(--color-text-muted)', fontSize: '0.9rem', whiteSpace: 'nowrap' }}>
                  indoornav.app/
                </span>
                <input id="org-slug"
                  type="text"
                  className="input-field"
                  placeholder="aknm-polytechnic"
                  value={formData.slug}
                  onChange={(e) => setFormData(prev => ({ ...prev, slug: e.target.value }))}
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn-primary"
              disabled={formLoading}
              style={{ padding: '10px 24px', fontSize: '0.9rem' }}
            >
              {formLoading ? 'Creating...' : 'Create Organization'}
            </button>
          </form>
        </div>
      )}

      {/* Invite Admin Modal */}
      {invitingOrgId && (
        <div className="surface-card" style={{ padding: '24px', marginBottom: '20px', borderColor: 'var(--color-accent-blue)' }}>
          <h3 style={{ fontWeight: 600, marginBottom: '16px' }}>Invite Org Admin</h3>

          {inviteError && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              color: 'var(--color-error)',
              fontSize: '0.85rem',
              marginBottom: '16px',
            }}>
              {inviteError}
            </div>
          )}

          <form onSubmit={handleInviteAdmin}>
            <div className="form-pair">
              <div>
                <label className="input-label" htmlFor="invite-email">Admin Email</label>
                <input id="invite-email"
                  type="email"
                  className="input-field"
                  placeholder="admin@org.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="input-label" htmlFor="invite-password">Initial Password</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input id="invite-password"
                    type={showInvitePassword ? 'text' : 'password'}
                    className="input-field"
                    style={{ paddingRight: '42px', width: '100%' }}
                    placeholder="••••••••"
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showInvitePassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowInvitePassword((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: '8px',
                      background: 'none',
                      border: 'none',
                      padding: '4px',
                      cursor: 'pointer',
                      color: 'var(--color-text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                  >
                    {showInvitePassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="submit"
                className="btn-primary"
                disabled={inviteLoading}
                style={{ padding: '8px 20px', fontSize: '0.85rem' }}
              >
                {inviteLoading ? 'Creating Account...' : 'Create Admin User'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setInvitingOrgId(null)}
                style={{ padding: '8px 16px', fontSize: '0.85rem' }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Organizations List */}
      {organizations.length === 0 ? (
        <div className="surface-card" style={{ padding: '48px', textAlign: 'center' }}>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            No organizations yet. Create your first one above.
          </p>
        </div>
      ) : (
        <div className="org-rows">
          {organizations.map(org => (
            <div key={org.id} className="org-row">
              <OrganizationIcon type={org.type} />
              <div>
                <h3 className="font-semibold">{org.name}</h3>
                <div className="org-meta">
                  <span>/{org.slug}</span>
                  <span>·</span>
                  <span>{org.type}</span>
                  <span>·</span>
                  <span>{new Date(org.created_at).toLocaleDateString()}</span>
                </div>
              </div>
              <div className="org-actions">
                <Link className="btn-secondary" to={'/admin?org='+org.id}>Map studio</Link>
                <button
                  className="btn-secondary"
                  style={{ padding: '6px 14px', fontSize: '0.8rem' }}
                  onClick={() => {
                    setInvitingOrgId(org.id);
                    setInviteError('');
                  }}
                >
                  + Add Admin
                </button>
                <button
                  className="btn-secondary"
                  style={{ padding: '6px 14px', fontSize: '0.8rem', color: 'var(--color-error)' }}
                  onClick={() => handleDeleteOrg(org.id, org.name)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
