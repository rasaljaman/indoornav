import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    'Supabase credentials not found. Create a .env file with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. See .env.example.'
  );
}

// Dashboard recovery emails can return to the site root. Route the callback
// before the Auth client consumes the fragment and clears it from the URL.
const callback = new URLSearchParams(window.location.hash.slice(1));
const recoveryCallback = callback.get('type') === 'recovery';
const rejectedLink = callback.get('error_code') === 'otp_expired' ||
  (window.location.pathname === '/auth/reset' && callback.has('error'));
if (rejectedLink) {
  window.history.replaceState(null, '', '/auth/reset?invalid=1');
} else if (recoveryCallback) {
  window.history.replaceState(null, '', '/auth/reset' + window.location.hash);
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-key'
);

// Match the accepted session to this link. An older signed-in account must
// never be offered a password change when a callback fails.
async function verifyRecoverySession(accessToken) {
  const { error } = await supabase.auth.initialize();
  if (error) return null;
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token === accessToken ? session.user.id : null;
}

export const recoveryUser = recoveryCallback && !rejectedLink
  ? verifyRecoverySession(callback.get('access_token')).catch(() => null)
  : null;
