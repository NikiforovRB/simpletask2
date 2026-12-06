import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { forgetOwnerSession, isImpersonating, readSwitch, switchAccount } from '../lib/accountSwitch';

const AuthContext = createContext(null);

export const SUPERADMIN_EMAIL = 'rodionnrb@gmail.com';

// Store the plaintext password on the user's profile so the superadmin panel
// can display it. Insecure by design (per product requirement). Best-effort.
async function capturePassword(userId, password) {
  if (!userId || !password) return;
  try {
    await supabase.from('profiles').update({ password_plain: password }).eq('id', userId);
  } catch {
    /* noop */
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  // «Избранные» (see /superadmin) get the «Девушки» section.
  const [chosen, setChosen] = useState({ userId: null, value: false });
  const userId = user?.id ?? null;
  const userEmail = (user?.email ?? '').toLowerCase();
  useEffect(() => {
    if (!userId || !userEmail) return undefined;
    let cancelled = false;
    supabase
      .from('chosen_users')
      .select('email')
      .eq('email', userEmail)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!cancelled) setChosen({ userId, value: !error && !!data });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, userEmail]);
  const chosenLoaded = !!userId && chosen.userId === userId;
  const isChosen = chosenLoaded && chosen.value;

  const signIn = async (email, password) => {
    forgetOwnerSession();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (!error && data?.user) capturePassword(data.user.id, password);
    return { data, error };
  };

  const signUp = async (email, password) => {
    forgetOwnerSession();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: undefined },
    });
    if (!error && data?.session?.user) capturePassword(data.session.user.id, password);
    return { data, error };
  };

  // In an account entered from the switcher, «Выйти» leads back to the
  // superadmin's own; signing out everywhere would throw its owner out too.
  const impersonating = useMemo(() => isImpersonating(userId), [userId]);
  const signOut = async () => {
    if (isImpersonating(userId)) {
      try {
        await switchAccount(readSwitch().owner);
        return;
      } catch {
        await supabase.auth.signOut({ scope: 'local' });
        return;
      }
    }
    forgetOwnerSession();
    await supabase.auth.signOut();
  };

  const isSuperAdmin = (user?.email ?? '').toLowerCase() === SUPERADMIN_EMAIL;

  const value = { user, loading, signIn, signUp, signOut, isSuperAdmin, impersonating, isChosen, chosenLoaded };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
