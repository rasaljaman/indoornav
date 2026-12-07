import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { recoveryUser, supabase } from '../../lib/supabase';

import { getAdminProfile } from '../../lib/auth';

const invalidLink = 'This reset link has expired or is invalid. Request a fresh email below.';

export default function PasswordResetPage() {
  const [params] = useSearchParams();
  const [request, setRequest] = useState(null);
  const org = request?.org || params.get('org');
  const slug = request?.slug || params.get('slug');
  const superAdmin = request?.superAdmin || params.get('role') === 'super_admin';
  const login = org && slug ? '/' + encodeURIComponent(slug) + '/admin/login' : superAdmin ? '/super-admin/login' : '/';
  const [mode, setMode] = useState(recoveryUser ? 'checking' : 'request');
  const [accountLabel, setAccountLabel] = useState('');
  const [userId, setUserId] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(params.has('invalid') ? invalidLink : '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!recoveryUser) return;
    let active = true;
    recoveryUser.then(async id => {
      let context = null;
      if (id) {
        const { data: { session } } = await supabase.auth.getSession();
        const key = 'indoorNavReset:' + session?.user.email?.toLowerCase();
        try { context = JSON.parse(localStorage.getItem(key)); } catch { /* Storage may be disabled. */ }
        if (!active) return;
        setRequest(context);
      }
      if (id) {
        const profile = await getAdminProfile(id);
        if (!active) return;
        const { data: { session } } = await supabase.auth.getSession();
        if (!active) return;
        const role = profile?.role === 'super_admin' ? 'Super Admin' : profile?.role === 'org_admin' ? 'Organization admin' : 'Account';
        setAccountLabel(role + ' · ' + (session?.user.email || ''));
        if (context && (context.superAdmin || context.org) && (context.superAdmin ? profile?.role !== 'super_admin' : profile?.role !== 'org_admin' || profile.org_id !== context.org)) {
          setMode('request');
          setError('This email belongs to a different account. Request a reset with the admin email assigned to this login.');
          return;
        }
      }
      if (!active) return;
      setUserId(id);
      setMode(id ? 'change' : 'request');
      if (!id) setError(invalidLink);
    }).catch(() => {
      if (active) { setMode('request'); setError('Could not verify this admin account. Request a new link to try again.'); }
    });
    return () => { active = false; };
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (mode === 'request') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: new URL('/auth/reset', window.location.origin).href,
        });
        if (error) throw error;
        try { localStorage.setItem('indoorNavReset:' + email.trim().toLowerCase(), JSON.stringify({ org, slug, superAdmin })); } catch { /* Recovery still verifies the emailed account. */ }
        setMode('sent');
      } else if (mode === 'change') {
        if (password !== confirmation) throw new Error('The passwords do not match.');
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || session.user.id !== userId) {
          setMode('request');
          throw new Error(invalidLink);
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPassword('');
        setConfirmation('');
        try { localStorage.removeItem('indoorNavReset:' + session.user.email.toLowerCase()); } catch { /* Optional context. */ }
        setMode('done');
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <header>
          <span className="symbol"><KeyRound size={21} /></span>
          <h1>{superAdmin ? 'Reset Super Admin password' : org ? 'Reset organization admin password' : 'Reset your password'}</h1>
        </header>
        {accountLabel && <p>{accountLabel}</p>}
        {error && <p role="alert">{error}</p>}
        {mode === 'checking' && <p role="status">Checking your reset link…</p>}
        {mode === 'sent' && <p role="status">If this email belongs to an account, a reset link is on its way. Open the newest email in this browser.</p>}
        {mode === 'done' && <p role="status">Your password has been updated.</p>}
        {(mode === 'request' || mode === 'change') && (
          <form onSubmit={submit}>
            {mode === 'request' ? (
              <label className="input-label">{superAdmin ? 'Super Admin email' : org ? 'Organization admin email' : 'Admin email'}
                <input className="input-field" type="email" autoComplete="email" required
                  value={email} onChange={event => setEmail(event.target.value)} />
              </label>
            ) : (
              <>
                <label className="input-label">New password
                  <input className="input-field" type="password" autoComplete="new-password" required
                    value={password} onChange={event => setPassword(event.target.value)} />
                </label>
                <label className="input-label">Confirm new password
                  <input className="input-field" type="password" autoComplete="new-password" required
                    value={confirmation} onChange={event => setConfirmation(event.target.value)} />
                </label>
              </>
            )}
            <button className="btn-primary" disabled={busy} type="submit">
              {busy ? 'Please wait…' : mode === 'request' ? 'Send reset email' : 'Save new password'}
            </button>
          </form>
        )}
        <p style={{ marginTop: 20 }}>
          {mode === 'done' ? <a href={login}>Continue to IndoorNav</a> : <Link to={login}>Back to login</Link>}
        </p>
      </section>
    </main>
  );
}
