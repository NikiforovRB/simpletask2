import { supabase } from './supabase';

const KEY = 'account-switch';

/**
 * The superadmin's way between accounts, kept in this browser:
 *   owner        — their own account, { id, email };
 *   pinned       — the accounts kept in the switcher;
 *   directory    — everyone there is, to search from inside another account;
 *   ownerSession — while in someone else's account, the session to come back to;
 *   as           — whose account that is.
 */
export function readSwitch() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || 'null');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function saveSwitch(patch) {
  const next = { pinned: [], directory: [], ...readSwitch(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage is full or off: the switcher just forgets */
  }
  return next;
}

/** The superadmin's own account, the first time they open the switcher. */
export function adoptOwner(user) {
  const store = readSwitch();
  if (store?.owner?.id === user.id) return store;
  return saveSwitch({ owner: { id: user.id, email: user.email }, pinned: [], directory: [], ownerSession: null, as: null });
}

/** Whether this account was entered from the switcher. */
export function isImpersonating(userId) {
  const store = readSwitch();
  return !!(userId && store?.ownerSession && store.as === userId && store.owner?.id !== userId);
}

/** Dropped on any ordinary sign-in, so that whoever comes next can't come back into the superadmin. */
export function forgetOwnerSession() {
  if (readSwitch()?.ownerSession) saveSwitch({ ownerSession: null, as: null });
}

async function callAdmin(body) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body });
  if (error) {
    let message = error.message || 'Ошибка запроса';
    try {
      const ctx = await error.context?.json?.();
      if (ctx?.error) message = ctx.error;
    } catch {
      /* noop */
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

/** Everyone with an account; remembered, so that it can be searched from inside another one. */
export async function loadAccounts() {
  const data = await callAdmin({ action: 'accounts' });
  const accounts = (data?.accounts ?? [])
    .map((a) => ({ id: a.id, email: a.email }))
    .sort((a, b) => a.email.localeCompare(b.email));
  saveSwitch({ directory: accounts });
  return accounts;
}

const tokensOf = (session) => session && { access_token: session.access_token, refresh_token: session.refresh_token };

/** Back into the superadmin's own session, ending the borrowed one. */
async function toOwner(store) {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user?.id === store.owner.id) return;
  if (!store.ownerSession) throw new Error('Войдите в свой аккаунт заново');
  // Ends only the session made for the switch: its account stays signed in everywhere else.
  if (session) {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      /* it lapses on its own */
    }
  }
  const { data, error } = await supabase.auth.setSession(store.ownerSession);
  saveSwitch({ ownerSession: null, as: null });
  if (error || data?.session?.user?.id !== store.owner.id) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error('Сессия вашего аккаунта истекла — войдите заново');
  }
}

let overlay = null;
function showOverlay(text) {
  overlay?.remove();
  overlay = document.createElement('div');
  overlay.className = 'account-switch-overlay';
  overlay.setAttribute('role', 'status');
  const spinner = document.createElement('span');
  spinner.className = 'account-switch-overlay__spinner';
  const label = document.createElement('span');
  label.className = 'account-switch-overlay__text';
  label.textContent = text;
  overlay.append(spinner, label);
  document.body.append(overlay);
}
function hideOverlay() {
  overlay?.remove();
  overlay = null;
}

/**
 * Into another account, or back into one's own: through the superadmin's
 * session, which is put aside meanwhile. The page starts over in the account
 * switched to.
 */
export async function switchAccount(target) {
  const store = readSwitch();
  if (!store?.owner) throw new Error('Переключение доступно только суперадмину');
  const back = target.id === store.owner.id;
  showOverlay(back ? 'Возвращаемся в ваш аккаунт…' : `Переключаемся на ${target.email}…`);
  try {
    await toOwner(store);
    if (!back) {
      const { token_hash: tokenHash } = await callAdmin({ action: 'impersonate', id: target.id });
      const { data: { session: own } } = await supabase.auth.getSession();
      saveSwitch({ ownerSession: tokensOf(own), as: target.id });
      let { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
      if (error) ({ data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' }));
      if (error || !data?.session) {
        saveSwitch({ ownerSession: null, as: null });
        throw new Error(error?.message || 'Не удалось войти в аккаунт');
      }
    }
  } catch (e) {
    hideOverlay();
    throw e;
  }
  window.location.replace('/');
}
