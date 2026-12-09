import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPopover } from './CalendarPopover';
import { ReminderTime } from './KanbanReminderPicker';
import { ReminderNoteLine } from './ReminderNote';
import { MONTH_GENITIVE_RU, WEEKDAY_SHORT_RU, toLocalDateString } from '../constants';
import { useAutoGrow } from '../hooks/useAutoGrow';
import { DEFAULT_COLUMN_COLOR, dateColumnTitle, dueInDays, shortDate } from '../lib/kanbanCards';
import {
  MEETINGS, clientsByDay, clockOf, contactAction, enterSends, meetingCount, meetingLabel, meetingsOf, momentOf,
  shiftWeeks, weekOf,
} from '../lib/crm';
import { notificationPermission, requestNotificationPermission } from '../lib/reminders';
import leftIcon from '../assets/left.svg';
import rightIcon from '../assets/right.svg';
import calendarIcon from '../assets/calendar.svg';
import './TaskTimePanel.css';
import './KanbanCrm.css';

export const CheckGlyph = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const PhoneGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path
      d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** The mark of a messenger, or a handset for a plain call — in the colour of the text. */
export function MessengerIcon({ kind }) {
  if (kind === 'telegram') {
    return (
      <svg className="crm-icon" viewBox="1.5 2.5 21 19" aria-hidden>
        <path
          fill="currentColor"
          d="M21.9 4.3 18.7 19.4c-.2 1-.9 1.3-1.7.8l-4.7-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.8 8.8-8c.4-.3-.1-.5-.6-.2L6.6 13.2 2 11.8c-1-.3-1-1 .2-1.5L20.6 3.2c.8-.3 1.6.2 1.3 1.1z"
        />
      </svg>
    );
  }
  if (kind === 'whatsapp') {
    return (
      <svg className="crm-icon" viewBox="4.8 4.8 14.4 14.4" aria-hidden>
        <path fill="currentColor" d="M12 5.2a6.8 6.8 0 0 0-5.86 10.25L5.2 18.8l3.45-.9A6.8 6.8 0 1 0 12 5.2zm0 12.4a5.6 5.6 0 0 1-2.86-.78l-.2-.12-2.05.54.55-2-.13-.21A5.6 5.6 0 1 1 12 17.6z" />
        <path fill="currentColor" d="M15.07 13.4c-.17-.08-1-.49-1.15-.55-.15-.06-.27-.08-.38.09-.11.17-.44.55-.54.66-.1.11-.2.13-.37.04a4.6 4.6 0 0 1-2.3-2c-.17-.3.17-.28.5-.93.05-.11.03-.2-.02-.29l-.52-1.25c-.14-.33-.28-.28-.38-.29h-.33a.63.63 0 0 0-.46.21 1.93 1.93 0 0 0-.6 1.44 3.36 3.36 0 0 0 .7 1.78 7.7 7.7 0 0 0 2.95 2.6c1.1.47 1.53.51 2.08.43.34-.05 1-.41 1.15-.81.14-.4.14-.74.1-.81-.04-.07-.15-.11-.32-.2z" />
      </svg>
    );
  }
  if (kind === 'max') return <span className="crm-icon crm-icon--max" aria-hidden />;
  return (
    <span className="crm-icon crm-icon--phone">
      <PhoneGlyph />
    </span>
  );
}

/** A camera for a video call, two people for a meeting in person. */
export function MeetingGlyph({ kind, className = '' }) {
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  return (
    <svg className={`crm-meeting-glyph ${className}`} viewBox="0 0 24 24" aria-hidden>
      {kind === 'video' ? (
        <>
          <rect x="2.5" y="6" width="13" height="12" rx="2.5" {...line} />
          <path d="M15.5 10.2 20 7.6a.8.8 0 0 1 1.2.7v7.4a.8.8 0 0 1-1.2.7l-4.5-2.6" {...line} />
        </>
      ) : (
        <>
          <circle cx="9" cy="8" r="3.5" {...line} />
          <path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1" {...line} />
          <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.2a5 5 0 0 1 3 4.6V20" {...line} />
        </>
      )}
    </svg>
  );
}

/**
 * Whether a touch was a video call or a meeting in person: two marks, at most
 * one of them on, a press on the lit one taking it off again.
 */
export function MeetingPicker({ value = null, onChange, className = '' }) {
  return (
    <span className={`crm-meeting ${className}`} role="group" aria-label="Формат касания">
      {MEETINGS.map((m) => {
        const on = value === m.id;
        return (
          <button
            key={m.id}
            type="button"
            className={`crm-meeting__btn ${on ? 'crm-meeting__btn--on' : ''}`}
            aria-pressed={on}
            aria-label={m.label}
            title={m.label}
            onClick={() => onChange(on ? null : m.id)}
          >
            <MeetingGlyph kind={m.id} />
          </button>
        );
      })}
    </span>
  );
}

/**
 * One press from the board to the client: the chat in their messenger, or a
 * call. Pressed inside a card it does not open the card or start a drag.
 * With `label` it also says what it does.
 */
export function ContactButton({ card, className = '', label = false }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  const action = contactAction(card);
  if (!action) return null;
  return (
    <a
      className={`crm-contact-btn ${className}`}
      href={action.url}
      target={action.kind === 'phone' ? undefined : '_blank'}
      rel="noreferrer"
      title={action.title}
      aria-label={action.title}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!action.copy) return;
        navigator.clipboard?.writeText(action.copy).catch(() => {});
        setCopied(true);
      }}
    >
      <MessengerIcon kind={action.kind} />
      {label && <span className="crm-contact-btn__label">{action.title}</span>}
      {copied && <span className="crm-contact-btn__copied" role="status">Номер скопирован</span>}
    </a>
  );
}

/** The circle a reminder is ticked off by. `onPick` gets the circle, to anchor the form to. */
export function CrmCheck({ onPick, className = '' }) {
  return (
    <button
      type="button"
      className={`crm-check ${className}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onPick(e.currentTarget);
      }}
      aria-label="Выполнено"
      title="Выполнено"
    >
      <CheckGlyph />
    </button>
  );
}

const stageColor = (column) => column?.accent_color || DEFAULT_COLUMN_COLOR;

/**
 * The column of the board a client sits in, shown the way the column shows
 * itself — its title over its strip — and changed from a list of all of them.
 */
export function CrmStagePicker({ columns, columnId, onPick }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const current = columns.find((c) => c.id === columnId) || null;

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    // Captured before the panel hears it: Escape closes the list, not the panel.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    const list = listRef.current;
    (list?.querySelector('[aria-selected="true"]') || list?.querySelector('button'))?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const onListKey = (e) => {
    const items = [...(listRef.current?.querySelectorAll('button') || [])];
    const at = items.indexOf(document.activeElement);
    const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (go === undefined || !items.length) return;
    e.preventDefault();
    items[(go + items.length) % items.length].focus();
  };

  return (
    <div className={`crm-stage ${open ? 'crm-stage--open' : ''}`} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="crm-stage__trigger"
        style={{ '--stage': current ? stageColor(current) : 'var(--border-strong)' }}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="crm-stage__row">
          <span key={current?.id ?? 'none'} className={`crm-stage__title ${current ? '' : 'crm-stage__title--none'}`}>
            {current ? current.title || 'Без названия' : 'Не выбран'}
          </span>
          <svg className="crm-stage__chevron" viewBox="0 0 16 16" aria-hidden>
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span key={`strip-${current?.id ?? 'none'}`} className="crm-stage__strip" aria-hidden />
      </button>
      <ul className="crm-stage__menu" role="listbox" aria-label="Этап воронки" ref={listRef} inert={!open} onKeyDown={onListKey}>
        {columns.map((c, i) => {
          const on = c.id === columnId;
          return (
            <li key={c.id} role="none">
              <button
                type="button"
                role="option"
                aria-selected={on}
                className={`crm-stage__option ${on ? 'crm-stage__option--on' : ''}`}
                style={{ '--stage': stageColor(c), '--i': Math.min(i, 10) }}
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                  onPick(c.id);
                }}
              >
                <span className="crm-stage__row">
                  <span className="crm-stage__dot" aria-hidden />
                  <span className="crm-stage__option-title">{c.title || 'Без названия'}</span>
                  {on && <CheckGlyph />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const Chevron = ({ className, up = false }) => (
  <svg className={className} viewBox="0 0 16 16" aria-hidden>
    <path
      d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** One source in the list being set up: renamed in place, moved, taken off. */
function SourceRow({ source, first, last, onRename, onMove, onDelete }) {
  const [title, setTitle] = useState(source.title);
  const [seen, setSeen] = useState(source.title);
  const [asking, setAsking] = useState(false);
  if (seen !== source.title) {
    setSeen(source.title);
    setTitle(source.title);
  }

  if (asking) {
    return (
      <li className="crm-source__row crm-source__row--ask">
        <span className="crm-source__ask">{`Удалить «${source.title || 'Без названия'}»?`}</span>
        <button type="button" className="crm-btn" onClick={() => setAsking(false)}>Нет</button>
        <button type="button" className="crm-btn crm-btn--danger" onClick={() => onDelete(source.id)}>Удалить</button>
      </li>
    );
  }
  return (
    <li className="crm-source__row">
      <input
        className="crm-source__input"
        value={title}
        maxLength={80}
        aria-label="Название источника"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const next = title.trim();
          if (!next) setTitle(source.title);
          else if (next !== source.title) onRename(source.id, next);
        }}
      />
      <button type="button" className="crm-source__tool" disabled={first} onClick={() => onMove(source.id, -1)} aria-label="Выше" title="Выше">
        <Chevron up />
      </button>
      <button type="button" className="crm-source__tool" disabled={last} onClick={() => onMove(source.id, 1)} aria-label="Ниже" title="Ниже">
        <Chevron />
      </button>
      <button type="button" className="crm-source__tool crm-source__tool--danger" onClick={() => setAsking(true)} aria-label="Удалить" title="Удалить">
        <svg viewBox="0 0 16 16" aria-hidden>
          <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    </li>
  );
}

/**
 * Where a client came from: one of the sources of the board, picked from a
 * short list. The same list is set up from inside it — sources added, renamed,
 * moved up and down and taken off — without leaving the card.
 */
export function CrmSourcePicker({ sources, sourceId, onPick, onAdd, onUpdate, onDelete, onReorder }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const addRef = useRef(null);
  const current = sources.find((s) => s.id === sourceId) || null;

  const close = () => {
    setOpen(false);
    setEditing(false);
    setDraft('');
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) close();
    };
    // Captured before the panel hears it: Escape steps back out of the list,
    // one level at a time, instead of closing the panel.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (editing) {
        setEditing(false);
        setDraft('');
        return;
      }
      close();
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, editing]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      if (sources.length === 0) addRef.current?.focus({ preventScroll: true });
      return;
    }
    const list = listRef.current;
    (list?.querySelector('[aria-selected="true"]') || list?.querySelector('button'))?.focus({ preventScroll: true });
    // Only on opening and on coming back from setting up, not on every change of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  const onListKey = (e) => {
    const items = [...(listRef.current?.querySelectorAll('button') || [])];
    const at = items.indexOf(document.activeElement);
    const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (go === undefined || !items.length) return;
    e.preventDefault();
    items[(go + items.length) % items.length].focus();
  };

  const pick = (id) => {
    close();
    triggerRef.current?.focus({ preventScroll: true });
    if (id !== (sourceId ?? null)) onPick(id);
  };

  const move = (id, by) => {
    const ids = sources.map((s) => s.id);
    const from = ids.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    onReorder(ids);
  };

  const add = () => {
    const title = draft.trim();
    if (!title) return;
    onAdd(title);
    setDraft('');
    addRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className={`crm-source ${open ? 'crm-source--open' : ''}`} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="crm-source__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="crm-source__label">Источник</span>
        <span className={`crm-source__value ${current ? '' : 'crm-source__value--none'}`}>
          {current ? current.title || 'Без названия' : 'Не указан'}
        </span>
        <Chevron className="crm-source__chevron" />
      </button>

      <div className="crm-source__menu" inert={!open}>
        {editing ? (
          <div className="crm-source__edit">
            <div className="crm-source__edit-head">
              <span>Источники</span>
              <button
                type="button"
                className="crm-btn"
                onClick={() => {
                  setEditing(false);
                  setDraft('');
                }}
              >
                Готово
              </button>
            </div>
            {sources.length > 0 && (
              <ul className="crm-source__rows">
                {sources.map((s, i) => (
                  <SourceRow
                    key={s.id}
                    source={s}
                    first={i === 0}
                    last={i === sources.length - 1}
                    onRename={(id, title) => onUpdate(id, { title })}
                    onMove={move}
                    onDelete={onDelete}
                  />
                ))}
              </ul>
            )}
            <form
              className="crm-source__add"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <input
                ref={addRef}
                className="crm-source__input"
                value={draft}
                maxLength={80}
                placeholder="Новый источник"
                aria-label="Новый источник"
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="crm-source__tool" disabled={!draft.trim()} aria-label="Добавить" title="Добавить">
                <svg viewBox="0 0 16 16" aria-hidden>
                  <path d="M8 3.5v9M3.5 8h9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </form>
          </div>
        ) : (
          <>
            <ul className="crm-source__list" role="listbox" aria-label="Источник" ref={listRef} onKeyDown={onListKey}>
              {[{ id: null, title: 'Не указан' }, ...sources].map((s) => {
                const on = (sourceId ?? null) === s.id;
                return (
                  <li key={s.id ?? 'none'} role="none">
                    <button
                      type="button"
                      role="option"
                      aria-selected={on}
                      className={`crm-source__option ${on ? 'crm-source__option--on' : ''} ${s.id ? '' : 'crm-source__option--none'}`}
                      onClick={() => pick(s.id)}
                    >
                      <span className="crm-source__option-title">{s.title || 'Без названия'}</span>
                      {on && <CheckGlyph />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="crm-source__manage" onClick={() => setEditing(true)}>
              {sources.length ? 'Настроить список' : 'Добавить источники'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const MORE_INFO_KEY = 'crm-more-info-open';
const MORE_FIELDS = [
  { id: 'company', placeholder: 'Название компании' },
  { id: 'rubric', placeholder: 'Рубрика' },
  { id: 'address', placeholder: 'Адрес' },
  { id: 'email', placeholder: 'Email', inputMode: 'email' },
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One field of the more-about-the-client block, saved on a pause and on leaving it. */
function MoreField({ field, value: saved, onSave }) {
  const [value, setValue] = useState(saved || '');
  const [seen, setSeen] = useState(saved || '');
  if ((saved || '') !== seen) {
    setSeen(saved || '');
    setValue(saved || '');
  }
  useEffect(() => {
    if (value === (saved || '')) return undefined;
    const t = setTimeout(() => onSave(value), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const text = value.trim();
  // Of several addresses, separated by commas, the letter goes to the first.
  const firstEmail = text.split(/[,;\s]+/)[0];
  const link = field.id === 'email' && EMAIL_RE.test(firstEmail)
    ? { href: `mailto:${firstEmail}`, title: `Написать на ${firstEmail}`, blank: false }
    : field.id === 'address' && text
      ? { href: `https://yandex.ru/maps/?text=${encodeURIComponent(text)}`, title: 'Открыть на карте', blank: true }
      : null;
  return (
    <label className={`crm-more__field crm-more__field--${field.id}`}>
      <input
        type="text"
        inputMode={field.inputMode}
        autoComplete="off"
        autoCapitalize={field.id === 'email' ? 'off' : undefined}
        spellCheck={field.id === 'email' ? false : undefined}
        value={value}
        placeholder={field.placeholder}
        aria-label={field.placeholder}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          const next = value.trim();
          if (next !== value) setValue(next);
          if (next !== (saved || '')) onSave(next);
        }}
      />
      {link && (
        <a
          className="crm-more__link"
          href={link.href}
          target={link.blank ? '_blank' : undefined}
          rel="noreferrer"
          title={link.title}
          aria-label={link.title}
        >
          {field.id === 'email' ? (
            <svg viewBox="0 0 16 16" aria-hidden>
              <rect x="2" y="3.5" width="12" height="9" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M2.6 4.5L8 8.6l5.4-4.1" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" aria-hidden>
              <path d="M8 14.2s4.4-4.1 4.4-7.6A4.4 4.4 0 0 0 3.6 6.6c0 3.5 4.4 7.6 4.4 7.6Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <circle cx="8" cy="6.6" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          )}
        </a>
      )}
    </label>
  );
}

/**
 * What else is known about the client — the company, its address, its line of
 * business and an email — folded away under a quiet button until it is asked
 * for. Open or folded, it stays so from one card to the next.
 */
export function CrmMoreInfo({ card, onUpdate }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(MORE_INFO_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setOpen((v) => {
      try {
        localStorage.setItem(MORE_INFO_KEY, v ? '0' : '1');
      } catch {
        /* private mode */
      }
      return !v;
    });
  };
  const filled = MORE_FIELDS.filter((f) => (card[f.id] || '').trim()).length;

  return (
    <div className={`crm-more ${open ? 'crm-more--open' : ''}`}>
      <button type="button" className="crm-more__toggle" aria-expanded={open} onClick={toggle}>
        <span>{open ? 'Скрыть дополнительную информацию' : 'Показать больше информации'}</span>
        {!open && filled > 0 && <span className="crm-more__count">{filled}</span>}
        <svg className="crm-more__chevron" viewBox="0 0 16 16" aria-hidden>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="crm-more__body" inert={!open}>
        <div className="crm-more__fields">
          {MORE_FIELDS.map((f) => (
            <MoreField key={f.id} field={f} value={card[f.id]} onSave={(v) => onUpdate({ [f.id]: v })} />
          ))}
        </div>
      </div>
    </div>
  );
}

const NEXT_DAYS = [
  { offset: 1, label: 'Завтра' },
  { offset: 2, label: 'Послезавтра' },
];

/**
 * Ticking a reminder off: what came of it, which goes into the history, and
 * when to get back to the client — or nothing, if there is no next time. The
 * next time can carry a comment of its own, in a colour of the cards. The
 * marks in the corner say whether it was a video call or a meeting in person.
 */
export function CrmDoneForm({ initialNote = '', onSubmit, onBack }) {
  const [note, setNote] = useState(initialNote);
  const [meeting, setMeeting] = useState(null);
  const [next, setNext] = useState(null);
  const [at, setAt] = useState('');
  const [nextNote, setNextNote] = useState('');
  const [nextColor, setNextColor] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const noteRef = useAutoGrow(note);

  const chips = NEXT_DAYS.map((d) => ({ date: dueInDays(d.offset), label: d.label }));
  if (next && !chips.some((c) => c.date === next)) chips.push({ date: next, label: shortDate(next) });

  const submit = () => {
    if (next && at && notificationPermission() === 'default') requestNotificationPermission();
    onSubmit({
      body: note.trim(),
      meeting,
      next: next ? { date: next, time: at || null, note: nextNote.trim(), color: nextColor } : null,
    });
  };

  return (
    <div
      className="task-time crm-done"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
        if (e.target.tagName === 'TEXTAREA' && !enterSends()) return;
        e.preventDefault();
        submit();
      }}
    >
      <div className="task-time__head">
        {onBack && (
          <button type="button" className="task-time__back" onClick={onBack} aria-label="Назад" title="Назад">
            <img src={leftIcon} alt="" />
          </button>
        )}
        <span className="task-time__title">Задача выполнена</span>
        <MeetingPicker value={meeting} onChange={setMeeting} className="crm-done__meeting" />
      </div>

      <textarea
        ref={noteRef}
        className="crm-done__note"
        rows={2}
        autoFocus
        value={note}
        maxLength={2000}
        placeholder="Итог касания — необязательно"
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="task-time__label">Следующая задача</div>
      <div className="task-time__chips">
        <button
          type="button"
          className={`task-time__chip${!next ? ' task-time__chip--on' : ''}`}
          onClick={() => { setNext(null); setPickerOpen(false); }}
        >
          Нет
        </button>
        {chips.map((c) => (
          <button
            key={c.date}
            type="button"
            className={`task-time__chip${c.date === next ? ' task-time__chip--on' : ''}`}
            onClick={() => { setNext(c.date); setPickerOpen(false); }}
          >
            {c.label}
          </button>
        ))}
        <button
          type="button"
          className={`task-time__chip task-time__chip--icon${pickerOpen ? ' task-time__chip--on' : ''}`}
          onClick={() => setPickerOpen((v) => !v)}
          aria-label="Другая дата"
          title="Другая дата"
        >
          <img src={calendarIcon} alt="" />
        </button>
      </div>
      {pickerOpen && (
        <div className="task-time__picker">
          <CalendarPopover value={next || dueInDays(1)} onChange={setNext} onClose={() => setPickerOpen(false)} />
        </div>
      )}

      {next && <ReminderTime at={at} onChange={setAt} />}
      {next && (
        <ReminderNoteLine
          value={nextNote}
          color={nextColor}
          onChange={setNextNote}
          onColor={setNextColor}
          placeholder="Комментарий к следующей задаче"
          className="crm-done__next-note"
        />
      )}

      <div className="task-time__actions">
        <button type="button" className="task-time__apply" onClick={submit}>
          Готово
        </button>
      </div>
    </div>
  );
}

const PAST_DAYS = [
  { offset: 0, label: 'Сегодня' },
  { offset: -1, label: 'Вчера' },
  { offset: -2, label: 'Позавчера' },
];

/**
 * When a touch happened, for one written down after the fact. `onNow` puts
 * it back to the moment it is written.
 */
export function TouchWhenPicker({ value, onApply, onNow }) {
  const start = value ? new Date(value) : new Date();
  const [day, setDay] = useState(toLocalDateString(start));
  const [at, setAt] = useState(clockOf(start.toISOString()));
  const [pickerOpen, setPickerOpen] = useState(false);

  const chips = PAST_DAYS.map((d) => ({ date: dueInDays(d.offset), label: d.label }));
  if (!chips.some((c) => c.date === day)) chips.push({ date: day, label: shortDate(day) });

  const apply = () => onApply(momentOf(day, at));

  return (
    <div
      className="task-time"
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); apply(); }
      }}
    >
      <div className="task-time__head">
        <span className="task-time__title">Когда было касание</span>
      </div>
      <div className="task-time__chips">
        {chips.map((c) => (
          <button
            key={c.date}
            type="button"
            className={`task-time__chip${c.date === day ? ' task-time__chip--on' : ''}`}
            onClick={() => { setDay(c.date); setPickerOpen(false); }}
          >
            {c.label}
          </button>
        ))}
        <button
          type="button"
          className={`task-time__chip task-time__chip--icon${pickerOpen ? ' task-time__chip--on' : ''}`}
          onClick={() => setPickerOpen((v) => !v)}
          aria-label="Другая дата"
          title="Другая дата"
        >
          <img src={calendarIcon} alt="" />
        </button>
      </div>
      {pickerOpen && (
        <div className="task-time__picker">
          <CalendarPopover value={day} onChange={setDay} onClose={() => setPickerOpen(false)} />
        </div>
      )}
      <div className="task-time__times">
        <input
          type="time"
          step={60}
          required
          className="task-time__input"
          value={at}
          onChange={(e) => setAt(e.target.value)}
          aria-label="Время"
        />
      </div>
      <div className="task-time__actions">
        <button type="button" className="task-time__apply" onClick={apply}>
          Готово
        </button>
        {onNow && (
          <button type="button" className="task-time__clear" onClick={onNow}>
            Сейчас
          </button>
        )}
      </div>
    </div>
  );
}

const byTime = (a, b) => Date.parse(a.touched_at) - Date.parse(b.touched_at);

/** "27 окт — 2 ноя". */
function weekLabel(week) {
  const part = (day) => {
    const d = new Date(`${day}T12:00:00`);
    return `${d.getDate()} ${MONTH_GENITIVE_RU[d.getMonth()].slice(0, 3)}`;
  };
  return `${part(week[0])} — ${part(week[6])}`;
}

/**
 * The work of the board, day by day: how many clients were got hold of and
 * how many video calls and meetings it took, a week at a time, and for the day
 * picked — whom and what came of it, one line per client however many
 * touches it took.
 */
export function CrmStats({ touches, cards, archived = [], onOpenCard }) {
  const today = dueInDays(0);
  const [day, setDay] = useState(today);
  const byDay = useMemo(() => clientsByDay(touches), [touches]);
  const week = weekOf(day);
  const weekTotal = week.reduce((sum, d) => sum + (byDay.get(d)?.size || 0), 0);
  const list = [...(byDay.get(day)?.entries() || [])]
    .map(([cardId, dayTouches]) => ({ cardId, touches: dayTouches.slice().sort(byTime) }))
    .sort((a, b) => byTime(a.touches.at(-1), b.touches.at(-1)));
  // Every call and meeting counts, two with the same client too.
  const touchesOf = (days) => days.flatMap((d) => [...(byDay.get(d)?.values() || [])].flat());
  const dayMeetings = meetingsOf(touchesOf([day]));
  const weekMeetings = meetingsOf(touchesOf(week));
  const live = new Map(cards.map((c) => [c.id, c]));
  const gone = new Map(archived.map((c) => [c.id, c]));

  return (
    <div className="crm-stats">
      <div className="crm-stats__head">
        <span className="crm-stats__title">Клиенты в работе</span>
        <span className="crm-stats__nav">
          <button
            type="button"
            className="crm-stats__arrow"
            onClick={() => setDay(shiftWeeks(day, -1))}
            aria-label="Неделей раньше"
            title="Неделей раньше"
          >
            <img src={leftIcon} alt="" />
          </button>
          <span className="crm-stats__range">{weekLabel(week)}</span>
          <button
            type="button"
            className="crm-stats__arrow"
            disabled={week[6] >= today}
            onClick={() => {
              const next = shiftWeeks(day, 1);
              setDay(next > today ? today : next);
            }}
            aria-label="Неделей позже"
            title="Неделей позже"
          >
            <img src={rightIcon} alt="" />
          </button>
        </span>
      </div>

      <div className="crm-stats__week">
        {week.map((d) => {
          const n = byDay.get(d)?.size || 0;
          const ahead = d > today;
          const met = meetingsOf(touchesOf([d]));
          return (
            <button
              key={d}
              type="button"
              className={`crm-stats__day ${d === day ? 'crm-stats__day--on' : ''} ${d === today ? 'crm-stats__day--today' : ''}`}
              disabled={ahead}
              onClick={() => setDay(d)}
            >
              <span className="crm-stats__wd">{WEEKDAY_SHORT_RU[new Date(`${d}T12:00:00`).getDay()]}</span>
              <span className={`crm-stats__n ${n === 0 ? 'crm-stats__n--zero' : ''}`}>{ahead ? '' : n}</span>
              {!ahead && (
                <span className="crm-stats__day-meets">
                  {MEETINGS.map((m) => (
                    <span
                      key={m.id}
                      className={`crm-stats__day-meet ${met[m.id] ? '' : 'crm-stats__day-meet--zero'}`}
                      title={meetingCount(m, met[m.id])}
                    >
                      <MeetingGlyph kind={m.id} />
                      {met[m.id]}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="crm-stats__total">
        <span>{`За неделю: ${weekTotal}`}</span>
        {MEETINGS.filter((m) => weekMeetings[m.id] > 0).map((m) => (
          <span key={m.id} className="crm-stats__week-meet" title={`${meetingCount(m, weekMeetings[m.id])} за неделю`}>
            <MeetingGlyph kind={m.id} />
            {weekMeetings[m.id]}
          </span>
        ))}
      </div>

      <div className="crm-stats__day-head">
        <span>{dateColumnTitle(day)}</span>
        <span className="crm-stats__count">{list.length}</span>
      </div>
      {list.length > 0 && (
        <div className="crm-stats__meetings">
          {MEETINGS.map((m) => (
            <span key={m.id} className={`crm-stats__meet ${dayMeetings[m.id] ? '' : 'crm-stats__meet--zero'}`}>
              <MeetingGlyph kind={m.id} />
              {meetingCount(m, dayMeetings[m.id])}
            </span>
          ))}
        </div>
      )}
      {list.length === 0 ? (
        <p className="crm-stats__empty">В этот день касаний не было.</p>
      ) : (
        <ul className="crm-stats__list">
          {list.map(({ cardId, touches: dayTouches }) => {
            const card = live.get(cardId);
            const content = (
              <>
                <span className="crm-stats__time">{clockOf(dayTouches.at(-1).touched_at)}</span>
                <span className="crm-stats__text">
                  <span className="crm-stats__who">
                    {(card || gone.get(cardId))?.title || 'Удалённая плашка'}
                    {dayTouches.length > 1 && <span className="crm-stats__times">{` ×${dayTouches.length}`}</span>}
                  </span>
                  {dayTouches.map((t) => (t.body || t.meeting) && (
                    <span key={t.id} className="crm-stats__body">
                      {t.meeting && <MeetingGlyph kind={t.meeting} className="crm-stats__mark" />}
                      {t.body || meetingLabel(t.meeting)}
                    </span>
                  ))}
                </span>
              </>
            );
            return (
              <li key={cardId}>
                {card ? (
                  <button type="button" className="crm-stats__row" onClick={() => onOpenCard(card.id)}>
                    {content}
                  </button>
                ) : (
                  <div className="crm-stats__row crm-stats__row--gone">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
