import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../contexts/AuthContext';
import { adoptOwner, loadAccounts, readSwitch, saveSwitch, switchAccount } from '../lib/accountSwitch';
import './AccountSwitcher.css';

const RESULTS = 6;

const hueOf = (text) => {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};

function Avatar({ email, own }) {
  const letter = (email || '?').trim().charAt(0).toUpperCase();
  return (
    <span
      className={`account-switch__avatar ${own ? 'account-switch__avatar--own' : ''}`}
      style={{ '--hue': hueOf(email || '') }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

const CheckGlyph = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const SwapGlyph = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M5 2.5v10M5 12.5 2.5 10M5 12.5 7.5 10M11 13.5v-10M11 3.5 8.5 6M11 3.5 13.5 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const BackGlyph = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M6.5 4 2.5 8l4 4M3 8h7a3.5 3.5 0 0 1 0 7H9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The superadmin's switch between accounts, at the bottom of the left menu:
 * their own account, the ones pinned here, and a search through everyone
 * else. Inside another account it is how to get back.
 */
export function AccountSwitcher() {
  const { user, isSuperAdmin, impersonating } = useAuth();
  const visible = !!user && (isSuperAdmin || impersonating);
  const [store, setStore] = useState(() => (visible && isSuperAdmin ? adoptOwner(user) : readSwitch()));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const [place, setPlace] = useState(null);

  // The list of everyone, fresh whenever it is opened from the superadmin's own account.
  useEffect(() => {
    if (!open || !isSuperAdmin) return undefined;
    let cancelled = false;
    loadAccounts()
      .then(() => !cancelled && setStore(readSwitch()))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [open, isSuperAdmin]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.max(r.width, 280);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      setPlace({ left, width, bottom: window.innerHeight - r.top + 6 });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const onDown = (e) => {
      if (popRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  const owner = store?.owner ?? null;
  const pinned = useMemo(
    () => (store?.pinned ?? []).filter((a) => a.id !== owner?.id),
    [store, owner],
  );
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const taken = new Set([owner?.id, ...pinned.map((a) => a.id)]);
    return (store?.directory ?? [])
      .filter((a) => !taken.has(a.id) && a.email.toLowerCase().includes(q))
      .sort((a, b) => Number(!a.email.toLowerCase().startsWith(q)) - Number(!b.email.toLowerCase().startsWith(q)))
      .slice(0, RESULTS);
  }, [query, store, owner, pinned]);

  if (!visible || !owner) return null;

  const go = async (account) => {
    if (busy || account.id === user.id) return;
    setBusy(true);
    setError('');
    try {
      await switchAccount(account);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  const pinAndGo = (account) => {
    setStore(saveSwitch({ pinned: [...pinned, account] }));
    setQuery('');
    go(account);
  };
  const unpin = (id) => setStore(saveSwitch({ pinned: pinned.filter((a) => a.id !== id) }));

  const accounts = [{ ...owner, own: true }, ...pinned];

  return (
    <div className={`account-switch ${impersonating ? 'account-switch--away' : ''}`}>
      <button
        type="button"
        ref={triggerRef}
        className={`account-switch__trigger ${open ? 'account-switch__trigger--open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Переключить аккаунт"
      >
        <Avatar email={user.email} own={!impersonating} />
        <span className="account-switch__who">
          <span className="account-switch__email">{user.email}</span>
          <span className="account-switch__note">{impersonating ? 'Вы в чужом аккаунте' : 'Ваш аккаунт'}</span>
        </span>
        <span className="account-switch__swap"><SwapGlyph /></span>
      </button>
      {impersonating && (
        <button
          type="button"
          className="account-switch__back"
          onClick={() => go(owner)}
          disabled={busy}
          title={`Вернуться в ${owner.email}`}
          aria-label="Вернуться в свой аккаунт"
        >
          <BackGlyph />
        </button>
      )}

      {open && place && createPortal(
        <div
          ref={popRef}
          className="account-switch__pop"
          style={{ left: place.left, width: place.width, bottom: place.bottom }}
          role="menu"
        >
          <div className="account-switch__head">Быстрое переключение</div>
          <ul className="account-switch__list">
            {accounts.map((a) => {
              const current = a.id === user.id;
              return (
                <li key={a.id} className="account-switch__row">
                  <button
                    type="button"
                    role="menuitem"
                    className={`account-switch__item ${current ? 'account-switch__item--current' : ''}`}
                    onClick={() => go(a)}
                    disabled={busy}
                  >
                    <Avatar email={a.email} own={a.own} />
                    <span className="account-switch__who">
                      <span className="account-switch__email">{a.email}</span>
                      {a.own && <span className="account-switch__note">Мой аккаунт</span>}
                    </span>
                    {current && <span className="account-switch__check"><CheckGlyph /></span>}
                  </button>
                  {!a.own && !current && (
                    <button
                      type="button"
                      className="account-switch__unpin"
                      onClick={() => unpin(a.id)}
                      aria-label={`Убрать ${a.email} из списка`}
                      title="Убрать из списка"
                    >
                      ×
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="account-switch__search">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results[0]) pinAndGo(results[0]);
              }}
              placeholder="Добавить аккаунт: email…"
              autoFocus={pinned.length === 0}
              disabled={busy}
            />
          </div>
          {results.length > 0 && (
            <ul className="account-switch__list account-switch__list--found">
              {results.map((a) => (
                <li key={a.id} className="account-switch__row">
                  <button type="button" role="menuitem" className="account-switch__item" onClick={() => pinAndGo(a)} disabled={busy}>
                    <Avatar email={a.email} />
                    <span className="account-switch__who">
                      <span className="account-switch__email">{a.email}</span>
                    </span>
                    <span className="account-switch__add">Войти</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim() && results.length === 0 && (
            <div className="account-switch__empty">
              {(store?.directory ?? []).length
                ? 'Никого не нашлось'
                : isSuperAdmin ? 'Список аккаунтов загружается…' : 'Список аккаунтов откроется в вашем аккаунте'}
            </div>
          )}
          {error && <div className="account-switch__error">{error}</div>}
        </div>,
        document.body,
      )}
    </div>
  );
}
