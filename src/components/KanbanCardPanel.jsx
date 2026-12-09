import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { SortableTask } from './SortableTask';
import { DropSlot } from './DropSlot';
import { ColorPalette, LabelPicker, Popover, StarGlyph } from './KanbanView';
import { CalendarPopover } from './CalendarPopover';
import { getContainerIdForCard } from '../lib/dnd';
import { KanbanReminderPicker } from './KanbanReminderPicker';
import {
  CheckGlyph, ContactButton, CrmDoneForm, CrmMoreInfo, CrmSourcePicker, CrmStagePicker, MessengerIcon, PhoneGlyph,
} from './KanbanCrm';
import { TouchComposer, TouchHistory } from './KanbanTouches';
import { MESSENGERS, callHref, contactAction, maxLink, messengerLabel, telegramHandle } from '../lib/crm';
import {
  cardFill, cardLabels, formatDueDate, formatMoney, formatReminder, isOverdue, labelTextColor, moneyTotal,
  amountText, parseAmount, reminderState, withAlpha,
} from '../lib/kanbanCards';
import { DEFAULT_TASK_COLOR, toLocalDateString } from '../constants';
import { useMediaQuery } from '../hooks/useMediaQuery';
import plusIcon from '../assets/plus.svg';
import plusNavIcon from '../assets/plus-nav.svg';
import deleteIcon from '../assets/delete.svg';
import deleteNavIcon from '../assets/delete-nav.svg';
import calIcon from '../assets/cal.svg';
import tagIcon from '../assets/tag.svg';
import moneyIcon from '../assets/money.svg';
import moneyNavIcon from '../assets/money-nav.svg';
import notificationIcon from '../assets/notification.svg';
import './KanbanCardPanel.css';

const CLOSE_MS = 220;

/** A textarea that keeps its height at the height of its text. */
function useAutoGrow(value) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return ref;
}

/**
 * A comment on the reminder of a card — what to bring up, what to check — on
 * one line under it, growing as it is written. The dot before it picks its
 * colour from those of the cards; grey until one is picked. It is saved on the
 * way out of the field, or by Enter; Shift+Enter starts a new line.
 */
function ReminderNote({ card, onUpdateCard }) {
  const saved = card.remind_note || '';
  const [text, setText] = useState(saved);
  const [seen, setSeen] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const colorRef = useRef(null);
  const inputRef = useAutoGrow(text);
  // Typed and not saved yet: kept for a panel closed with the field still in use.
  const unsaved = useRef(null);

  // Changed from elsewhere — on another device, or by someone sharing the board.
  if (saved !== seen) {
    setSeen(saved);
    if (!editing) setText(saved);
  }

  const cardId = card.id;
  const save = (value) => {
    unsaved.current = null;
    const next = value.trim();
    if (next !== text) setText(next);
    if (next !== saved) onUpdateCard(cardId, { remind_note: next });
  };
  useEffect(() => () => {
    if (unsaved.current !== null) onUpdateCard(cardId, { remind_note: unsaved.current.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const color = card.remind_note_color;
  return (
    <div className="remind-note" style={color ? { '--note-color': color } : undefined}>
      <button
        type="button"
        ref={colorRef}
        className="remind-note__color"
        onClick={() => setPaletteOpen((v) => !v)}
        aria-label="Цвет комментария"
        title="Цвет комментария"
      />
      {paletteOpen && (
        <ColorPalette
          anchor={colorRef}
          value={color}
          allowNone
          noneLabel="Обычный серый"
          align="left"
          onPick={(c) => {
            onUpdateCard(cardId, { remind_note_color: c });
            setPaletteOpen(false);
          }}
          onClose={() => setPaletteOpen(false)}
        />
      )}
      <textarea
        ref={inputRef}
        className="remind-note__input"
        rows={1}
        value={text}
        placeholder="Комментарий к напоминанию"
        aria-label="Комментарий к напоминанию"
        onChange={(e) => {
          setText(e.target.value);
          unsaved.current = e.target.value;
        }}
        onFocus={() => setEditing(true)}
        onBlur={(e) => {
          setEditing(false);
          save(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

/**
 * Everything about one card, in a panel that slides in from the right: its
 * title, description, outline colour and its task list — the same list as in
 * "Планы", so the tasks keep their subtasks, colours, spacing and drag and
 * drop. The list is dragged in the dashboard's own DndContext, which is why
 * the panel is mounted there rather than inside the board.
 *
 * On a CRM board the card is a client: the task list gives way to their phone,
 * their messenger and the history of touches, read like a chat — the oldest on
 * top, the newest right above the line a new one is written into, and beside
 * that line the next touch, ticked off from there.
 */
export function KanbanCardPanel({
  card, tasks, getSubtasks, completedVisible = true,
  boardLabels = [], onAddLabel, onUpdateLabel, onDeleteLabel,
  onUpdateCard, onDeleteCard, onClose,
  onToggle, onUpdate, onDelete, onAddSubtask, onAddTask, onTaskContextMenu,
  editingTaskId, onEditingTaskConsumed,
  onCreateSiblingTask, onCreateSiblingSubtask, onCreateSubtaskAndEdit,
  crm: crmBoard = false, touches = [], onAddTouch, onUpdateTouch, onDeleteTouch, onCompleteReminder,
  columns = [], onMoveCard,
  sources = [], onAddSource, onUpdateSource, onDeleteSource, onReorderSources,
}) {
  // On a CRM board only a card without a date is a client. One with a date was
  // put straight into a day: a task for that day, kept like a card of any board.
  const crm = crmBoard && !card.due_date;
  const dayTask = crmBoard && !!card.due_date;
  const hasHover = useMediaQuery('(hover: hover)');
  const [closing, setClosing] = useState(false);
  const [title, setTitle] = useState(card.title || '');
  const [description, setDescription] = useState(card.description || '');
  // Which of the colour pickers of the header is open: 'title', 'border',
  // 'bg' or none of them.
  const [openPalette, setOpenPalette] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [plusHover, setPlusHover] = useState(false);
  const [delHover, setDelHover] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const remindBtnRef = useRef(null);
  const [phone, setPhone] = useState(card.phone || '');
  const [telegram, setTelegram] = useState(card.telegram || '');
  const [maxProfile, setMaxProfile] = useState(card.max_link || '');
  const [amount, setAmount] = useState(amountText(card.amount));
  // What is being typed into the history; ticking the reminder off takes it along.
  const [draft, setDraft] = useState('');
  const [doneOpen, setDoneOpen] = useState(false);
  const doneBtnRef = useRef(null);
  const bodyRef = useRef(null);
  const titleRef = useAutoGrow(title);
  const descRef = useAutoGrow(description);
  const titleColorRef = useRef(null);
  const borderColorRef = useRef(null);
  const bgColorRef = useRef(null);
  const labelsBtnRef = useRef(null);
  const dueBtnRef = useRef(null);

  const requestClose = useRef(null);
  requestClose.current = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, CLOSE_MS);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') requestClose.current?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Typing is saved on a short pause, so the board behind the panel keeps up
  // without a write per keystroke.
  const cardId = card.id;
  useEffect(() => {
    if (title === (card.title || '')) return undefined;
    const t = setTimeout(() => onUpdateCard(cardId, { title }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, cardId]);

  useEffect(() => {
    if (description === (card.description || '')) return undefined;
    const t = setTimeout(() => onUpdateCard(cardId, { description }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [description, cardId]);

  useEffect(() => {
    if (phone === (card.phone || '')) return undefined;
    const t = setTimeout(() => onUpdateCard(cardId, { phone }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, cardId]);

  useEffect(() => {
    if (telegram === (card.telegram || '')) return undefined;
    const t = setTimeout(() => onUpdateCard(cardId, { telegram }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telegram, cardId]);

  useEffect(() => {
    if (maxProfile === (card.max_link || '')) return undefined;
    const t = setTimeout(() => onUpdateCard(cardId, { max_link: maxProfile }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxProfile, cardId]);

  // The way to write to the client follows what is typed, not what has been saved.
  const contact = { ...card, phone, telegram, max_link: maxProfile };
  const canWrite = !!contactAction(contact);

  const saveAmount = (text) => {
    const next = parseAmount(text);
    const was = card.amount == null ? null : Number(card.amount);
    if (next !== was) onUpdateCard(cardId, { amount: next });
    return next;
  };

  useEffect(() => {
    const t = setTimeout(() => saveAmount(amount), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, cardId]);

  const cardTouches = useMemo(
    () => (crm ? touches.filter((t) => t.card_id === cardId) : []),
    [crm, touches, cardId],
  );

  // Opened at the newest touch, like a chat, and kept there as touches are added.
  const touchCount = cardTouches.length;
  const seenTouches = useRef(null);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!crm || !el) return;
    const first = seenTouches.current === null;
    if (first || touchCount > seenTouches.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: first ? 'auto' : 'smooth' });
    }
    seenTouches.current = touchCount;
  }, [crm, touchCount]);

  // Whatever grows or shrinks once it is open — the notes, the dock, the panel
  // itself — the history stays at its newest touch, unless scrolled up from it.
  const hasTouches = touchCount > 0;
  // The details stay pinned only while they leave the history room: long
  // notes would otherwise run off the bottom with no way to scroll to them.
  const [pinFits, setPinFits] = useState(true);
  useEffect(() => {
    const el = bodyRef.current;
    if (!crm || !el || typeof ResizeObserver === 'undefined') return undefined;
    // Let go only of a scroll made by hand: the browser nudges the position by
    // itself as the history settles, and that is not leaving the newest touch.
    let atEnd = true;
    let byHand = false;
    const onHand = () => {
      byHand = true;
    };
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 8) atEnd = true;
      else if (byHand) atEnd = false;
    };
    const ro = new ResizeObserver(() => {
      const top = el.firstElementChild;
      // A margin either way, so that pinning, which changes the height a little, does not flip it back.
      if (top) setPinFits((was) => top.offsetHeight <= el.clientHeight * (was ? 0.6 : 0.55));
      if (atEnd) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    [...el.children].forEach((child) => ro.observe(child));
    const hands = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    hands.forEach((type) => el.addEventListener(type, onHand, { passive: true }));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro.disconnect();
      hands.forEach((type) => el.removeEventListener(type, onHand));
      el.removeEventListener('scroll', onScroll);
    };
  }, [crm, hasTouches]);

  const cardTasks = useMemo(
    () => tasks.filter((t) => t.card_id === cardId && !t.parent_id),
    [tasks, cardId],
  );
  const openTasks = useMemo(
    () => cardTasks.filter((t) => !t.completed_at).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [cardTasks],
  );
  const doneTasks = useMemo(
    () => cardTasks.filter((t) => t.completed_at).sort((a, b) => {
      const ca = a.completed_at || '';
      const cb = b.completed_at || '';
      return ca === cb ? (a.position ?? 0) - (b.position ?? 0) : (ca < cb ? -1 : 1);
    }),
    [cardTasks],
  );

  const money = !!card.money_mode;
  const total = useMemo(
    () => (money ? moneyTotal(openTasks, getSubtasks) : 0),
    [money, openTasks, getSubtasks],
  );

  const mainContainerId = getContainerIdForCard(cardId, false);
  const doneContainerId = getContainerIdForCard(cardId, true);

  const taskProps = {
    onToggle,
    onUpdate,
    onDelete,
    onAddSubtask,
    onTaskContextMenu,
    editingTaskId,
    onEditingTaskConsumed,
    onCreateSiblingTask,
    onCreateSiblingSubtask,
    onCreateSubtaskAndEdit,
    getSubtasks,
  };

  return (
    <div
      className={`kanban-panel-overlay ${closing ? 'kanban-panel-overlay--closing' : ''}`}
      onClick={() => requestClose.current?.()}
    >
      <aside
        className={`kanban-panel ${closing ? 'kanban-panel--closing' : ''}`}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="kanban-panel__head">
          <span className="kanban-panel__color-wrap">
            <button
              type="button"
              ref={titleColorRef}
              className="kanban-panel__title-color"
              style={{ background: card.title_color || 'var(--text-strong)' }}
              onClick={() => setOpenPalette((v) => (v === 'title' ? null : 'title'))}
              aria-label="Цвет заголовка плашки"
              title="Цвет заголовка плашки"
            />
            {openPalette === 'title' && (
              <ColorPalette
                anchor={titleColorRef}
                value={card.title_color}
                allowNone
                noneLabel="Обычный цвет"
                onPick={(c) => {
                  onUpdateCard(cardId, { title_color: c });
                  setOpenPalette(null);
                }}
                onClose={() => setOpenPalette(null)}
              />
            )}
          </span>
          <span className="kanban-panel__color-wrap">
            <button
              type="button"
              ref={borderColorRef}
              className={`kanban-panel__color ${card.border_color ? '' : 'kanban-panel__color--none'}`}
              style={card.border_color ? { borderColor: card.border_color } : undefined}
              onClick={() => setOpenPalette((v) => (v === 'border' ? null : 'border'))}
              aria-label="Цвет обводки плашки"
              title="Цвет обводки плашки"
            />
            {openPalette === 'border' && (
              <ColorPalette
                anchor={borderColorRef}
                value={card.border_color}
                allowNone
                noneLabel="Без обводки"
                onPick={(c) => {
                  onUpdateCard(cardId, { border_color: c });
                  setOpenPalette(null);
                }}
                onClose={() => setOpenPalette(null)}
              />
            )}
          </span>
          <span className="kanban-panel__color-wrap">
            <button
              type="button"
              ref={bgColorRef}
              className={`kanban-panel__bg ${card.bg_color ? '' : 'kanban-panel__bg--none'}`}
              style={card.bg_color ? { background: cardFill(card.bg_color), borderColor: withAlpha(card.bg_color, 0.5) } : undefined}
              onClick={() => setOpenPalette((v) => (v === 'bg' ? null : 'bg'))}
              aria-label="Цвет фона плашки"
              title="Цвет фона плашки"
            />
            {openPalette === 'bg' && (
              <ColorPalette
                anchor={bgColorRef}
                value={card.bg_color}
                allowNone
                noneLabel="Обычный фон"
                onPick={(c) => {
                  onUpdateCard(cardId, { bg_color: c });
                  setOpenPalette(null);
                }}
                onClose={() => setOpenPalette(null)}
              />
            )}
          </span>
          {crm && card.messenger && <ContactButton card={contact} className="kanban-panel__reach" />}
          {crm && callHref(card) && (
            <a className="crm-contact-btn kanban-panel__reach" href={callHref(card)} title="Позвонить" aria-label="Позвонить">
              <MessengerIcon kind="phone" />
            </a>
          )}
          <button
            type="button"
            className="kanban-panel__close"
            onClick={() => requestClose.current?.()}
            aria-label="Закрыть"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className={`kanban-panel__body ${crm ? 'kanban-panel__body--crm' : ''}`} ref={bodyRef}>
          <div className={crm && pinFits ? 'kanban-panel__top kanban-panel__top--pinned' : 'kanban-panel__top'}>
            <div className="kanban-panel__title-row" style={card.title_color ? { color: card.title_color } : undefined}>
              <textarea
                ref={titleRef}
                className="kanban-panel__title"
                value={title}
                rows={1}
                placeholder={crm ? 'Имя клиента' : 'Название плашки'}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => onUpdateCard(cardId, { title })}
              />
              {/* The star belongs to the reminder, as in the list of the day it puts on top. */}
              {card.remind_date && (
                <button
                  type="button"
                  className={`kanban-panel__star ${card.remind_starred ? 'kanban-panel__star--on' : ''}`}
                  onClick={() => onUpdateCard(cardId, { remind_starred: !card.remind_starred })}
                  aria-pressed={!!card.remind_starred}
                  aria-label={card.remind_starred ? 'Убрать из избранного' : 'В избранное'}
                  title={card.remind_starred ? 'Убрать из избранного' : 'В избранное: напоминание встанет первым в списке дня'}
                >
                  <StarGlyph filled={!!card.remind_starred} />
                </button>
              )}
            </div>

            {crm && columns.length > 0 && (
              <>
                <div className="kanban-panel__section-title">Этап воронки</div>
                <CrmStagePicker
                  columns={columns}
                  columnId={card.column_id}
                  onPick={(columnId) => {
                    // A dated card sits in its day column; sent to a stage, it gives
                    // the date up so it really is there, on top.
                    if (columnId === card.column_id && !card.due_date) return;
                    onMoveCard?.(cardId, columnId, 0);
                    if (card.due_date) onUpdateCard(cardId, { due_date: null });
                  }}
                />
              </>
            )}

            {crm && (
              <div className="crm-contact">
                <label className="crm-contact__phone">
                  <PhoneGlyph />
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    value={phone}
                    placeholder="Телефон"
                    aria-label="Телефон"
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => { if (phone !== (card.phone || '')) onUpdateCard(cardId, { phone }); }}
                  />
                </label>
                <div className="crm-contact__kinds" role="radiogroup" aria-label="Мессенджер">
                  {MESSENGERS.map((m) => {
                    const on = card.messenger === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={`crm-contact__kind ${on ? 'crm-contact__kind--on' : ''}`}
                        onClick={() => onUpdateCard(cardId, { messenger: on ? null : m.id })}
                      >
                        <MessengerIcon kind={m.id} />
                        {m.label}
                      </button>
                    );
                  })}
                </div>
                {card.messenger && (
                  <div className="crm-contact__chat">
                    {card.messenger === 'telegram' && (
                      <label className="crm-contact__handle">
                        <span className="crm-contact__at" aria-hidden>@</span>
                        <input
                          type="text"
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          value={telegram}
                          placeholder="Никнейм в Telegram"
                          aria-label="Никнейм в Telegram"
                          onChange={(e) => setTelegram(e.target.value)}
                          onBlur={() => {
                            // "@name" or a pasted t.me link is kept as the bare name.
                            const next = telegramHandle(telegram) || telegram.trim();
                            if (next !== telegram) setTelegram(next);
                            if (next !== (card.telegram || '')) onUpdateCard(cardId, { telegram: next });
                          }}
                        />
                      </label>
                    )}
                    {card.messenger === 'max' && (
                      <label className="crm-contact__handle">
                        <input
                          type="url"
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          value={maxProfile}
                          placeholder="Ссылка на профиль в Max: max.ru/u/…"
                          aria-label="Ссылка на профиль в Max"
                          title="В Max у клиента: «Контакты» → «+» → «Пригласить по ссылке». Без ссылки номер копируется и открывается Max"
                          onChange={(e) => setMaxProfile(e.target.value)}
                          onBlur={() => {
                            const next = maxLink(maxProfile) || maxProfile.trim();
                            if (next !== maxProfile) setMaxProfile(next);
                            if (next !== (card.max_link || '')) onUpdateCard(cardId, { max_link: next });
                          }}
                        />
                      </label>
                    )}
                    {canWrite ? (
                      <ContactButton card={contact} className="crm-contact__write" label />
                    ) : (
                      <span className="crm-contact__write crm-contact__write--off">
                        <MessengerIcon kind={card.messenger} />
                        {`Чтобы написать в ${messengerLabel(card.messenger)}, ${{
                          telegram: 'укажите телефон или никнейм',
                          whatsapp: 'укажите телефон',
                          max: 'укажите телефон или ссылку на профиль',
                        }[card.messenger]}`}
                      </span>
                    )}
                  </div>
                )}
                <div className="crm-contact__deal">
                  <label className="crm-contact__amount">
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={amount}
                      placeholder="Сумма"
                      aria-label="Сумма"
                      onChange={(e) => setAmount(e.target.value)}
                      onBlur={() => setAmount(amountText(saveAmount(amount)))}
                    />
                    <span className="crm-contact__currency" aria-hidden>₽</span>
                  </label>
                  <CrmSourcePicker
                    sources={sources}
                    sourceId={card.source_id}
                    onPick={(id) => onUpdateCard(cardId, { source_id: id })}
                    onAdd={onAddSource}
                    onUpdate={onUpdateSource}
                    onDelete={onDeleteSource}
                    onReorder={onReorderSources}
                  />
                </div>
              </div>
            )}
            <CrmMoreInfo card={card} onUpdate={(patch) => onUpdateCard(cardId, patch)} />

            {!crm && (
              <div className="kanban-panel__meta">
                <button
                  type="button"
                  ref={dueBtnRef}
                  className={`kanban-panel__due ${isOverdue(card.due_date) ? 'kanban-panel__due--overdue' : ''}`}
                  onClick={() => setDueOpen((v) => !v)}
                >
                  <img src={calIcon} alt="" />
                  {card.due_date ? formatDueDate(card.due_date) : 'Без срока'}
                </button>
                {card.due_date && !dayTask && (
                  <button
                    type="button"
                    className="kanban-panel__chip-clear"
                    onClick={() => onUpdateCard(cardId, { due_date: null })}
                  >
                    Убрать срок
                  </button>
                )}
                {/* A task of a CRM day has its day and nothing more: reminders
                    there are the next touches of clients. */}
                {!dayTask && (
                  <>
                    <button
                      type="button"
                      ref={remindBtnRef}
                      className={`kanban-panel__due kanban-panel__remind ${card.remind_date ? `kanban-panel__remind--${reminderState(card.remind_date)}` : ''}`}
                      onClick={() => setRemindOpen((v) => !v)}
                      title="Напоминание"
                    >
                      {card.remind_date ? <span className="kanban-panel__remind-dot" aria-hidden /> : <img src={notificationIcon} alt="" />}
                      {card.remind_date ? formatReminder(card.remind_date, card.remind_time) : 'Напоминание'}
                    </button>
                    {remindOpen && (
                      <Popover anchor={remindBtnRef} align="left" onClose={() => setRemindOpen(false)} className="kanban-remind-pop">
                        <KanbanReminderPicker
                          date={card.remind_date}
                          time={card.remind_time}
                          onApply={({ date, time }) => {
                            onUpdateCard(cardId, { remind_date: date, remind_time: time });
                            setRemindOpen(false);
                          }}
                          onClear={card.remind_date
                            ? () => {
                              onUpdateCard(cardId, { remind_date: null, remind_time: null });
                              setRemindOpen(false);
                            }
                            : null}
                        />
                      </Popover>
                    )}
                    <button
                      type="button"
                      className={`kanban-panel__due kanban-panel__money ${money ? 'kanban-panel__money--on' : ''}`}
                      onClick={() => onUpdateCard(cardId, { money_mode: !money })}
                      aria-pressed={money}
                      title="Суммы вместо галочек и итог под списком. Сумма пишется в начале задачи: «249 • MMB»"
                    >
                      <img src={money ? moneyNavIcon : moneyIcon} alt="" />
                      Деньги
                    </button>
                  </>
                )}
                {dueOpen && (
                  <Popover anchor={dueBtnRef} align="left" onClose={() => setDueOpen(false)} className="kanban-due-pop kanban-pop--calendar">
                    <CalendarPopover
                      value={card.due_date || null}
                      onChange={(dateStr) => onUpdateCard(cardId, { due_date: dateStr })}
                      onClose={() => setDueOpen(false)}
                    />
                    <div className="kanban-due-pop__actions">
                      <button
                        type="button"
                        className="kanban-due-pop__action"
                        onClick={() => {
                          onUpdateCard(cardId, { due_date: toLocalDateString(new Date()) });
                          setDueOpen(false);
                        }}
                      >
                        Сегодня
                      </button>
                      {!dayTask && (
                        <button
                          type="button"
                          className="kanban-due-pop__action kanban-due-pop__action--clear"
                          onClick={() => {
                            onUpdateCard(cardId, { due_date: null });
                            setDueOpen(false);
                          }}
                        >
                          Без срока
                        </button>
                      )}
                    </div>
                  </Popover>
                )}
              </div>
            )}
            {!crm && !dayTask && card.remind_date && <ReminderNote card={card} onUpdateCard={onUpdateCard} />}

            <div className="kanban-panel__labels">
              {cardLabels(card, boardLabels).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="kanban-panel__label"
                  style={{ background: l.color, color: labelTextColor(l.color) }}
                  onClick={() => onUpdateCard(cardId, {
                    label_ids: (card.label_ids || []).filter((x) => x !== l.id),
                  })}
                  title="Снять метку"
                >
                  {l.title || 'Метка'}
                  <span aria-hidden>×</span>
                </button>
              ))}
              <button
                type="button"
                ref={labelsBtnRef}
                className="kanban-panel__label-add"
                onClick={() => setLabelsOpen((v) => !v)}
              >
                <img src={tagIcon} alt="" />
                Метки
              </button>
              {labelsOpen && (
                <LabelPicker
                  anchor={labelsBtnRef}
                  boardId={card.board_id}
                  labels={boardLabels}
                  selected={card.label_ids || []}
                  onToggle={(id) => {
                    const ids = card.label_ids || [];
                    onUpdateCard(cardId, {
                      label_ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
                    });
                  }}
                  onAdd={onAddLabel}
                  onUpdate={onUpdateLabel}
                  onDelete={onDeleteLabel}
                  onClose={() => setLabelsOpen(false)}
                />
              )}
            </div>

            <div className="kanban-panel__section-title">{crm ? 'Заметки' : 'Описание'}</div>
            <textarea
              ref={descRef}
              className="kanban-panel__desc"
              value={description}
              rows={2}
              placeholder={crm ? 'Заметки о клиенте' : 'Любое описание'}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => onUpdateCard(cardId, { description })}
            />
          </div>

          {crm ? (
            <>
              <div className="kanban-panel__section-title">
                {touchCount > 0 ? `Касания · ${touchCount}` : 'Касания'}
              </div>
              {touchCount === 0 ? (
                <p className="crm-history__empty">Касаний пока нет — первое записывается внизу.</p>
              ) : (
                <TouchHistory touches={cardTouches} onUpdate={onUpdateTouch} onDelete={onDeleteTouch} />
              )}
            </>
          ) : (
            <>
              <div className="kanban-panel__tasks-head">
                <span className="kanban-panel__section-title">Задачи</span>
                <button
                  type="button"
                  className="kanban-panel__icon-btn"
                  onMouseEnter={() => hasHover && setPlusHover(true)}
                  onMouseLeave={() => hasHover && setPlusHover(false)}
                  onClick={() => onAddTask?.({
                    list_type: 'kanban',
                    project_id: card.board_id,
                    card_id: cardId,
                    text_color: DEFAULT_TASK_COLOR,
                  })}
                  aria-label="Добавить задачу"
                >
                  <img src={hasHover && plusHover ? plusNavIcon : plusIcon} alt="" />
                </button>
              </div>

              <ul className="kanban-panel__list">
                <SortableContext items={openTasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                  {openTasks.map((task, i) => (
                    <li key={task.id}>
                      <DropSlot id={mainContainerId} index={i} />
                      <SortableTask
                        task={task}
                        containerId={mainContainerId}
                        subtasks={getSubtasks(task.id)}
                        {...taskProps}
                      />
                    </li>
                  ))}
                </SortableContext>
                <li><DropSlot id={mainContainerId} index={openTasks.length} /></li>
              </ul>
              {money && openTasks.length > 0 && (
                <div className="kanban-panel__total">
                  <span>Итого</span>
                  <span className="kanban-panel__total-sum">{formatMoney(total)}</span>
                </div>
              )}

              {completedVisible && doneTasks.length > 0 && (
                <>
                  <div className="kanban-panel__section-title kanban-panel__section-title--done">Выполненные задачи</div>
                  <ul className="kanban-panel__list kanban-panel__list--completed">
                    <SortableContext items={doneTasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                      {doneTasks.map((task, i) => (
                        <li key={task.id}>
                          <DropSlot id={doneContainerId} index={i} />
                          <SortableTask
                            task={task}
                            containerId={doneContainerId}
                            subtasks={getSubtasks(task.id)}
                            isCompleted
                            {...taskProps}
                          />
                        </li>
                      ))}
                    </SortableContext>
                    <li><DropSlot id={doneContainerId} index={doneTasks.length} /></li>
                  </ul>
                </>
              )}
            </>
          )}
        </div>

        {crm && (
          <div className="crm-dock">
            <div className="crm-dock__next">
              <button
                type="button"
                ref={remindBtnRef}
                className={`kanban-panel__due kanban-panel__remind ${card.remind_date ? `kanban-panel__remind--${reminderState(card.remind_date)}` : ''}`}
                onClick={() => setRemindOpen((v) => !v)}
                title="Следующее касание"
              >
                {card.remind_date ? <span className="kanban-panel__remind-dot" aria-hidden /> : <img src={notificationIcon} alt="" />}
                {card.remind_date ? formatReminder(card.remind_date, card.remind_time) : 'Следующее касание'}
              </button>
              {card.remind_date && (
                <button
                  type="button"
                  ref={doneBtnRef}
                  className="crm-dock__done"
                  onClick={() => setDoneOpen((v) => !v)}
                >
                  <CheckGlyph />
                  Выполнено
                </button>
              )}
              {remindOpen && (
                <Popover anchor={remindBtnRef} align="left" onClose={() => setRemindOpen(false)} className="kanban-remind-pop">
                  <KanbanReminderPicker
                    date={card.remind_date}
                    time={card.remind_time}
                    onApply={({ date, time }) => {
                      onUpdateCard(cardId, { remind_date: date, remind_time: time });
                      setRemindOpen(false);
                    }}
                    onClear={card.remind_date
                      ? () => {
                        onUpdateCard(cardId, { remind_date: null, remind_time: null });
                        setRemindOpen(false);
                      }
                      : null}
                  />
                </Popover>
              )}
              {doneOpen && card.remind_date && (
                <Popover anchor={doneBtnRef} align="left" onClose={() => setDoneOpen(false)} className="kanban-remind-pop">
                  <CrmDoneForm
                    initialNote={draft}
                    onSubmit={(result) => {
                      onCompleteReminder?.(card, result);
                      setDraft('');
                      setDoneOpen(false);
                    }}
                  />
                </Popover>
              )}
            </div>
            {card.remind_date && <ReminderNote card={card} onUpdateCard={onUpdateCard} />}
            <TouchComposer
              text={draft}
              onText={setDraft}
              onSubmit={(touch) => onAddTouch?.({ board_id: card.board_id, card_id: cardId, ...touch })}
            />
          </div>
        )}

        {/* Far from the close button: a miss on a phone should not be the one
            press that deletes the card. */}
        <footer className="kanban-panel__foot">
          <button
            type="button"
            className="kanban-panel__icon-btn"
            onMouseEnter={() => hasHover && setDelHover(true)}
            onMouseLeave={() => hasHover && setDelHover(false)}
            onClick={() => setConfirmDelete(true)}
            aria-label="Удалить плашку"
            title="Удалить плашку"
          >
            <img src={hasHover && delHover ? deleteNavIcon : deleteIcon} alt="" />
          </button>
        </footer>
      </aside>

      {confirmDelete && (
        <div className="dashboard__settings-overlay" onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }}>
          <div className="dashboard__settings-popup" onClick={(e) => e.stopPropagation()}>
            <div className="dashboard__settings-title">Удалить плашку?</div>
            <p className="dashboard__confirm-text">
              {crm ? 'Плашка уйдёт в архив вместе с историей касаний.' : 'Задачи этой плашки также будут удалены.'}
            </p>
            <div className="dashboard__settings-edit-actions">
              <button type="button" className="dashboard__settings-submit" onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }}>
                Отмена
              </button>
              <button
                type="button"
                className="dashboard__settings-delete"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete(false);
                  onDeleteCard(cardId);
                  onClose();
                }}
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
