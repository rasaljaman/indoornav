import { ArrowLeft, Eye, EyeOff, Mail, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BrandLogo } from '../../components/ui/BrandMark';
import { getAdminProfile } from '../../lib/auth';
import { recoveryUser, supabase } from '../../lib/supabase';

const invalidLink = 'This reset link has expired or is invalid. Request a fresh email below.';

export default function PasswordResetPage() {
  const [params] = useSearchParams();
  const [request, setRequest] = useState(null);
  const org = request?.org || params.get('org');
  const slug = request?.slug || params.get('slug');
  const superAdmin = request?.superAdmin || params.get('role') === 'super_admin';
  const login = org && slug
    ? `/${encodeURIComponent(slug)}/admin/login`
    : superAdmin
      ? '/super-admin/login'
      : '/login';

  const [mode, setMode] = useState(recoveryUser ? 'checking' : 'request');
  const [accountLabel, setAccountLabel] = useState('');
  const [userId, setUserId] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState(params.has('invalid') ? invalidLink : '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!recoveryUser) return;
    let active = true;
    recoveryUser
      .then(async (id) => {
        let context = null;
        if (id) {
          const { data: { session } } = await supabase.auth.getSession();
          const key = 'indoorNavReset:' + session?.user.email?.toLowerCase();
          try {
            context = JSON.parse(localStorage.getItem(key));
          } catch {
            /* Storage may be disabled. */
          }
          if (!active) return;
          setRequest(context);
        }
        if (id) {
          const profile = await getAdminProfile(id);
          if (!active) return;
          const { data: { session } } = await supabase.auth.getSession();
          if (!active) return;
          const role = profile?.role === 'super_admin'
            ? 'Super Admin'
            : profile?.role === 'org_admin'
              ? 'Organization admin'
              : 'Account';
          setAccountLabel(role + ' · ' + (session?.user.email || ''));
          if (
            context &&
            (context.superAdmin || context.org) &&
            (context.superAdmin
              ? profile?.role !== 'super_admin'
              : profile?.role !== 'org_admin' || profile.org_id !== context.org)
          ) {
            setMode('request');
            setError('This email belongs to a different account. Request a reset with the admin email assigned to this login.');
            return;
          }
        }
        if (!active) return;
        setUserId(id);
        setMode(id ? 'change' : 'request');
        if (!id) setError(invalidLink);
      })
      .catch(() => {
        if (active) {
          setMode('request');
          setError('Could not verify this admin account. Request a new link to try again.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (mode === 'request') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: new URL('/auth/reset', window.location.origin).href,
        });
        if (resetError) throw resetError;
        try {
          localStorage.setItem(
            'indoorNavReset:' + email.trim().toLowerCase(),
            JSON.stringify({ org, slug, superAdmin }),
          );
        } catch {
          /* Recovery still verifies the emailed account. */
        }
        setMode('sent');
      } else if (mode === 'change') {
        if (password !== confirmation) throw new Error('The passwords do not match.');
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || session.user.id !== userId) {
          setMode('request');
          throw new Error(invalidLink);
        }
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) throw updateError;
        setPassword('');
        setConfirmation('');
        try {
          localStorage.removeItem('indoorNavReset:' + session.user.email.toLowerCase());
        } catch {
          /* Optional context. */
        }
        setMode('done');
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const heading = mode === 'change'
    ? 'Set a new password'
    : superAdmin
      ? 'Reset Super Admin password'
      : org
        ? 'Reset organization password'
        : 'Reset your password';

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface font-body">
      <div className="min-h-screen max-w-[440px] mx-auto px-4 py-6 flex flex-col justify-between">
        {/* Top-Left Brand */}
        <header className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 min-h-[44px]" aria-label="IndoorNav Home">
            <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
            <span className="font-headline text-[20px] font-semibold text-light-on-surface tracking-tight">
              IndoorNav
            </span>
          </Link>
        </header>

        {/* Centered Reset Block */}
        <main className="my-auto py-6 flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            {accountLabel && (
              <div className="inline-flex items-center gap-1.5 self-start px-3.5 py-1.5 rounded-full bg-light-surface-container border border-light-outline-variant">
                <ShieldCheck size={16} className="text-light-primary shrink-0" aria-hidden="true" />
                <span className="font-label text-xs font-semibold text-light-on-surface">
                  {accountLabel}
                </span>
              </div>
            )}

            <h1 className="font-headline text-2xl font-bold text-light-on-surface tracking-tight">
              {heading}
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant text-pretty">
              {mode === 'change'
                ? 'Choose a strong password to restore access to your IndoorNav workspace.'
                : 'Enter your assigned admin email address to receive a recovery link.'}
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-light-error-container text-light-on-error-container px-4 py-3 text-sm font-medium">
              {error}
            </div>
          )}

          {mode === 'checking' && (
            <div role="status" className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-4 py-3 text-sm text-light-on-surface-variant">
              Checking your reset link…
            </div>
          )}

          {mode === 'sent' && (
            <div role="status" className="rounded-xl bg-light-on-primary-container/50 border border-light-outline-variant px-4 py-3 text-sm text-light-on-surface">
              If this email belongs to an account, a reset link is on its way. Open the newest email in this browser.
            </div>
          )}

          {mode === 'done' && (
            <div role="status" className="rounded-xl bg-light-on-primary-container border border-light-primary/20 px-4 py-3 text-sm font-medium text-light-primary">
              Your password has been updated.
            </div>
          )}

          {(mode === 'request' || mode === 'change') && (
            <form onSubmit={submit} className="flex flex-col gap-4">
              {mode === 'request' ? (
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-semibold text-light-on-surface">
                    {superAdmin ? 'Super Admin email' : org ? 'Organization admin email' : 'Admin email'}
                  </span>
                  <div className="relative flex items-center">
                    <Mail size={17} className="absolute left-3.5 text-light-on-surface-variant pointer-events-none" aria-hidden="true" />
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="admin@organization.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full min-h-[48px] pl-10 pr-4 py-2 rounded-xl bg-white text-light-on-surface placeholder:text-light-outline border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none text-sm"
                    />
                  </div>
                </label>
              ) : (
                <>
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-xs font-semibold text-light-on-surface">
                      New Password
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        placeholder="Enter new password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full min-h-[48px] pl-4 pr-12 py-2 rounded-xl bg-white text-light-on-surface placeholder:text-light-outline border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-1.5 w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer"
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    <span className="text-xs text-light-on-surface-variant">
                      At least 10 characters with one number or symbol recommended.
                    </span>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-xs font-semibold text-light-on-surface">
                      Confirm Password
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        placeholder="Re-enter new password"
                        value={confirmation}
                        onChange={(e) => setConfirmation(e.target.value)}
                        className="w-full min-h-[48px] pl-4 pr-12 py-2 rounded-xl bg-white text-light-on-surface placeholder:text-light-outline border border-light-outline-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((prev) => !prev)}
                        aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute right-1.5 w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer"
                      >
                        {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </label>
                </>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center min-h-[48px] px-6 py-2.5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-sm font-semibold transition-colors disabled:opacity-60 mt-1 cursor-pointer"
              >
                {busy
                  ? 'Please wait…'
                  : mode === 'request'
                    ? 'Send reset email'
                    : 'Set New Password'}
              </button>
            </form>
          )}
        </main>

        {/* Bottom Link */}
        <footer className="pt-4 border-t border-light-outline-variant flex justify-center">
          {mode === 'done' ? (
            <a
              href={login}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 text-light-primary font-label text-sm font-semibold hover:underline"
            >
              Continue to IndoorNav
            </a>
          ) : (
            <Link
              to={login}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 text-light-primary font-label text-sm font-semibold hover:underline"
            >
              <ArrowLeft size={17} aria-hidden="true" />
              <span>Back to Sign In</span>
            </Link>
          )}
        </footer>
      </div>
    </div>
  );
}
