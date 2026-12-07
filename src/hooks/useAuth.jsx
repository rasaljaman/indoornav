import { useState, useEffect, useContext, createContext } from 'react';
import { supabase } from '../lib/supabase';
import { getAdminProfile } from '../lib/auth';

const AuthContext = createContext(null);

/**
 * AuthProvider wraps the app and provides auth state to all children.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null); // { id, role, org_id, email }
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let revision = 0;
    let timer;
    let activeId;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user ?? null;
      if (next && next.id === activeId) { setUser(next); return; }
      activeId = next?.id;
      const version = ++revision;
      clearTimeout(timer);
      setUser(next);
      setProfile(null);
      setLoading(Boolean(next));
      if (!next) return;
      // Query after the auth callback releases the session lock.
      timer = setTimeout(async () => {
        try {
          const result = await getAdminProfile(next.id);
          if (version === revision) setProfile(result);
        } catch (error) {
          console.error('Error loading admin profile:', error);
        } finally {
          if (version === revision) setLoading(false);
        }
      }, 0);
    });
    return () => {
      revision++;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, []);

  async function signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }

  const value = {
    user,
    profile,
    loading,
    signIn,
    signOut,
    isAuthenticated: !!user,
    isSuperAdmin: profile?.role === 'super_admin',
    isOrgAdmin: profile?.role === 'org_admin',
    orgId: profile?.org_id,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Hook to access auth state and actions.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
