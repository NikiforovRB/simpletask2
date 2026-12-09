import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  arrayMove,
  rectSortingStrategy,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TASK_COLORS } from '../constants';
import {
  DATE_FILTERS,
  DAY_ACCENT,
  DEFAULT_COLUMN_COLOR,
  OVERDUE_ACCENT,
  OVERDUE_KEY,
  TODAY_ACCENT,
  archiveDaysLeft,
  cardFill,
  cardLabels,
  dateColumnId,
  dateColumnKey,
  dateColumnTitle,
  dateFilterLimit,
  dueInDays,
  formatDueDate,
  formatMoney,
  formatReminder,
  formatStamp,
  isOverdue,
  labelTextColor,
  moneyLine,
  moneyTotal,
  reminderState,
  shortTime,
  taskMoney,
} from '../lib/kanbanCards';
import { ARCHIVE_DAYS } from '../hooks/useKanban';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { CalendarPopover } from './CalendarPopover';
import { KanbanReminderPicker } from './KanbanReminderPicker';
import { CheckGlyph, ContactButton, CrmCheck, CrmDoneForm, CrmStats } from './KanbanCrm';
import { CrmDayPlan } from './CrmDayPlan';
import { clientsOn } from '../lib/crm';
import plusIcon from '../assets/plus.svg';
import plusNavIcon from '../assets/plus-nav.svg';
import deleteIcon from '../assets/delete.svg';
import deleteNavIcon from '../assets/delete-nav.svg';
import deleteDangerIcon from '../assets/delete-danger.svg';
import dragIcon from '../assets/drag.svg';
import editIcon from '../assets/edit.svg';
import upIcon from '../assets/up.svg';
import upNavIcon from '../assets/up-nav.svg';
import downIcon from '../assets/down.svg';
import downNavIcon from '../assets/down-nav.svg';
import calIcon from '../assets/cal.svg';
import calNavIcon from '../assets/cal-nav.svg';
import calendarIcon from '../assets/calendar.svg';
import lineHeightIcon from '../assets/line-height.svg';
import horizontalIcon from '../assets/horizontal.svg';
import kanbanIcon from '../assets/align.svg';
import tagIcon from '../assets/tag.svg';
import tagNavIcon from '../assets/tag-nav.svg';
import layersIcon from '../assets/layers.svg';
import starIcon from '../assets/star.svg';
import zavtraIcon from '../assets/zavtra.svg';
import closeIcon from '../assets/close.svg';
import leftIcon from '../assets/left.svg';
import leftNavIcon from '../assets/left-nav.svg';
import rightIcon from '../assets/right.svg';
import rightNavIcon from '../assets/right-nav.svg';
import settingsIcon from '../assets/settings.svg';
import settingsNavIcon from '../assets/settings-nav.svg';
import archiveIcon from '../assets/archive.svg';
import archiveNavIcon from '../assets/archive-nav.svg';
import moneyIcon from '../assets/money.svg';
import notificationIcon from '../assets/notification.svg';
import checkIcon from '../assets/check.svg';
import './KanbanView.css';

const CARD_STEP = 80;
const DEFAULT_DAY_PLAN = 20;
const MAX_DAY_PLAN = 1000;
const MIN_COLUMN_WIDTH = 180;
const MAX_COLUMN_WIDTH = 640;
const COLUMN_WIDTH_STEP = 10;
/** The colours offered straight from the context menu of a card. */
const QUICK_COLORS = ['#f33737', '#f4ba04', '#15c466', '#5a86ee', '#613aaf', '#666666', '#00b5cc', '#c4d636'];

const slotId = (columnId, index) => `kslot::${columnId}::${index}`;

/** Which end of a column a new card joins. */
const newCardPosition = (board) => (board.kanban_new_card_position === 'start' ? 'start' : 'end');

/** Folding a column takes it sideways, or upwards when the columns are stacked. */
const foldIcon = (stacked, hover) => {
  if (stacked) return hover ? upNavIcon : upIcon;
  return hover ? leftNavIcon : leftIcon;
};

const unfoldIcon = (stacked, hover) => {
  if (stacked) return hover ? downNavIcon : downIcon;
  return hover ? rightNavIcon : rightIcon;
};

const groupByColumn = (list) => {
  const map = new Map();
  list.forEach((c) => {
    const bucket = map.get(c.column_id);
    if (bucket) bucket.push(c);
    else map.set(c.column_id, [c]);
  });
  return map;
};

function parseKanbanSlotId(id) {
  if (typeof id !== 'string' || !id.startsWith('kslot::')) return null;
  const rest = id.slice(7);
  const at = rest.lastIndexOf('::');
  if (at < 0) return null;
  const index = Number(rest.slice(at + 2));
  if (!Number.isFinite(index)) return null;
  return { columnId: rest.slice(0, at), index };
}

/**
 * A little panel drawn at the end of the page and placed under `anchor` by
 * hand. Inside the board it would be covered by the scrolling card lists and
 * by the drop targets that come after a column header, so nothing that has to
 * be clicked is left in the flow of the board.
 */
export function Popover({ anchor, onClose, className = '', align = 'right', children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const box = ref.current;
    const at = anchor?.current;
    if (!box || !at) return undefined;
    const vv = window.visualViewport;
    const place = () => {
      const a = at.getBoundingClientRect();
      // The part of the page that can be seen: with the keyboard of a phone
      // out, less than the window, and not always from its top.
      const viewTop = vv ? vv.offsetTop : 0;
      const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      // Taller than that, it scrolls inside rather than off the screen.
      const room = viewBottom - viewTop - 16;
      const tooTall = box.scrollHeight > room;
      box.style.maxHeight = tooTall ? `${room}px` : '';
      box.style.overflowY = tooTall ? 'auto' : '';
      const { offsetWidth: w, offsetHeight: h } = box;
      const wanted = align === 'left' ? a.left : a.right - w;
      box.style.left = `${Math.max(8, Math.min(wanted, window.innerWidth - w - 8))}px`;
      const lowest = Math.max(viewTop + 8, viewBottom - h - 8);
      let top = lowest;
      const focused = document.activeElement;
      const typing = vv && vv.height < window.innerHeight - 120 && box.contains(focused)
        && (focused.tagName === 'TEXTAREA' || focused.tagName === 'INPUT');
      // Typed into on a phone, it sits right over the keyboard: the browser
      // scrolls the page to bring the field into view, and a popover keeping
      // to its button would be carried off the screen along with it.
      if (!typing) {
        // Under the button, else over it, else as low as it can go and still be whole.
        const below = a.bottom + 6;
        const above = a.top - h - 6;
        if (below >= viewTop + 8 && below + h <= viewBottom - 8) top = below;
        else if (above >= viewTop + 8 && above + h <= viewBottom - 8) top = above;
      }
      box.style.top = `${top}px`;
      box.style.visibility = 'visible';
    };
    place();
    // What is inside can grow on its own — a calendar opened in a picker —
    // without the popover rendering again.
    const grown = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    grown?.observe(box);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    box.addEventListener('focusin', place);
    return () => {
      grown?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
      box.removeEventListener('focusin', place);
    };
  });

  useEffect(() => {
    const onDown = (e) => {
      // A press on the button that opened it is left to the button, which
      // closes the popover by toggling.
      if (ref.current?.contains(e.target) || anchor?.current?.contains(e.target)) return;
      onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, anchor]);

  return createPortal(
    <div className={`kanban-pop ${className}`} ref={ref} onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

/** The 13 task colours, offered for a column strip, a card outline or a title. */
export function ColorPalette({ anchor, value, onPick, allowNone = false, noneLabel = 'Без цвета', align = 'right', onClose }) {
  return (
    <Popover anchor={anchor} onClose={onClose} className="kanban-palette" align={align}>
      {allowNone && (
        <button
          type="button"
          className={`kanban-palette__none ${!value ? 'kanban-palette__none--active' : ''}`}
          onClick={() => onPick(null)}
        >
          {noneLabel}
        </button>
      )}
      <div className="kanban-palette__grid">
        {TASK_COLORS.map((c) => {
          const active = (value || '').toLowerCase() === c.toLowerCase();
          return (
            <span
              key={c}
              className={`kanban-palette__wrap ${active ? 'kanban-palette__wrap--active' : ''}`}
              style={{ '--swatch-color': c }}
            >
              <button
                type="button"
                className="kanban-palette__swatch"
                style={{ background: c }}
                onClick={() => onPick(c)}
                aria-label={c}
              />
            </span>
          );
        })}
      </div>
    </Popover>
  );
}

/** One label being renamed and recoloured. The name is saved on the way out. */
function LabelEditor({ label, onUpdate, onDelete, onDone }) {
  const [title, setTitle] = useState(label.title || '');
  const commit = () => {
    if (title !== (label.title || '')) onUpdate(label.id, { title });
    onDone();
  };
  return (
    <div className="kanban-labels__edit">
      <input
        className="kanban-labels__input"
        value={title}
        autoFocus
        placeholder="Название метки"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') onDone();
        }}
      />
      <div className="kanban-palette__grid">
        {TASK_COLORS.map((c) => (
          <span
            key={c}
            className={`kanban-palette__wrap ${(label.color || '').toLowerCase() === c ? 'kanban-palette__wrap--active' : ''}`}
            style={{ '--swatch-color': c }}
          >
            <button
              type="button"
              className="kanban-palette__swatch"
              style={{ background: c }}
              onClick={() => onUpdate(label.id, { color: c })}
              aria-label={c}
            />
          </span>
        ))}
      </div>
      <div className="kanban-labels__edit-actions">
        <button type="button" className="kanban-labels__done" onClick={commit}>
          Готово
        </button>
        <button
          type="button"
          className="kanban-labels__delete"
          onClick={() => {
            onDone();
            onDelete(label.id);
          }}
        >
          Удалить метку
        </button>
      </div>
    </div>
  );
}

/**
 * The labels of a board, offered to a card. The same panel both puts a label
 * on the card and looks after the label itself: a board rarely has more than a
 * handful of them, and a separate settings screen for six words would be worse
 * than the pencil next to each of them.
 */
export function LabelPicker({
  anchor, boardId, labels, selected = [], onToggle, onAdd, onUpdate, onDelete, onClose,
}) {
  const [editingId, setEditingId] = useState(null);

  const create = async () => {
    const color = TASK_COLORS[(labels.length + 2) % TASK_COLORS.length];
    const made = await onAdd(boardId, { title: '', color });
    if (!made) return;
    // A label made from a card is meant for that card.
    onToggle(made.id);
    setEditingId(made.id);
  };

  return (
    <Popover anchor={anchor} onClose={onClose} className="kanban-labels">
      {labels.length === 0 && (
        <div className="kanban-filter__empty">Меток пока нет.</div>
      )}
      {labels.map((l) => {
        const on = selected.includes(l.id);
        if (editingId === l.id) {
          return (
            <LabelEditor
              key={l.id}
              label={l}
              onUpdate={onUpdate}
              onDelete={onDelete}
              onDone={() => setEditingId(null)}
            />
          );
        }
        return (
          <div key={l.id} className="kanban-labels__row">
            <button
              type="button"
              className={`kanban-filter__item ${on ? 'kanban-filter__item--on' : ''}`}
              onClick={() => onToggle(l.id)}
            >
              <span className="kanban-menu__dot" style={{ background: l.color }} aria-hidden />
              <span className="kanban-filter__title">{l.title || 'Метка'}</span>
              {on && <span className="kanban-menu__check" aria-hidden>✓</span>}
            </button>
            <button
              type="button"
              className="kanban-labels__pencil"
              onClick={() => setEditingId(l.id)}
              aria-label="Изменить метку"
              title="Изменить метку"
            >
              <img src={editIcon} alt="" />
            </button>
          </div>
        );
      })}
      <button type="button" className="kanban-labels__add" onClick={create}>
        + Новая метка
      </button>
    </Popover>
  );
}

/**
 * A task line as it is previewed on a card (read-only apart from the tick).
 * On a «Деньги» card the tick gives way to the amount the line opens with, or
 * to what its subtasks add up to, shown dimmer, when it has none of its own.
 */
function CardTaskLine({ task, subtasks, showSubtasks, onToggle, money = false, depth = 0 }) {
  const children = subtasks(task.id);
  // The spacing a task was given in the plans — a wide gap or a divider — is
  // kept on the card, scaled down to the size of the preview.
  const top = task.top_style ?? 0;
  const line = money ? moneyLine(task.title) : null;
  const sum = money && line.amount === null ? taskMoney(task, subtasks) : line?.amount ?? null;
  const done = !!task.completed_at;
  return (
    <>
      <li className={`kanban-card__task kanban-card__task--depth-${depth} kanban-card__task--top-${top} ${money && done ? 'kanban-card__task--done' : ''}`}>
        {money ? (
          <span className={`kanban-card__task-sum ${line.amount === null ? 'kanban-card__task-sum--sub' : ''}`}>
            {sum === null ? '—' : formatMoney(sum)}
          </span>
        ) : (
          <button
            type="button"
            className={`kanban-card__task-check ${done ? 'kanban-card__task-check--done' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggle?.(task);
            }}
            aria-label={done ? 'Вернуть в список' : 'Выполнено'}
          >
            {done ? (
              <svg width="9" height="9" viewBox="0 0 16 16" aria-hidden>
                <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : children.length > 0 ? (
              // Two stripes: the same hint as in the plans, telling that the task
              // holds subtasks even when they are not drawn on the card.
              <span className="kanban-card__task-hint" aria-hidden>
                <span />
                <span />
              </span>
            ) : null}
          </button>
        )}
        <span
          className="kanban-card__task-title"
          style={{ color: done ? undefined : task.text_color || undefined }}
        >
          {line && line.amount !== null ? line.label : task.title || 'Без названия'}
        </span>
      </li>
      {showSubtasks && children.map((st) => (
        <CardTaskLine
          key={st.id}
          task={st}
          subtasks={subtasks}
          showSubtasks={showSubtasks}
          onToggle={onToggle}
          money={money}
          depth={depth + 1}
        />
      ))}
    </>
  );
}

/** The title of a card, typed over in place. Escape leaves it as it was. */
function CardTitleEditor({ card, onCommit, onDone }) {
  const [text, setText] = useState(card.title || '');
  const cancelled = useRef(false);
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  return (
    <textarea
      ref={ref}
      className="kanban-card__title-input"
      style={card.title_color ? { color: card.title_color } : undefined}
      rows={1}
      autoFocus
      value={text}
      placeholder="Название плашки"
      onChange={(e) => setText(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const next = text.trim();
        if (!cancelled.current && next !== (card.title || '')) onCommit(card.id, next);
        onDone();
      }}
    />
  );
}

function KanbanCard({
  card, settings, tasks, getSubtasks, boardLabels = [], hasHover = false, editing = false,
  onToggleTask, onOpen, onContextMenu, onToggleFold, onTitleCommit, onEditDone, onDoneReminder,
  dragHandleProps, overlay = false,
}) {
  // A card is dragged by its whole body, so a click only counts as a click
  // while the pointer stayed put.
  const downAt = useRef(null);
  const [foldHover, setFoldHover] = useState(false);
  // Under a finger the body of a card is not a drag handle: the board is
  // swiped left and right across the cards, and every swipe would pick one up.
  // There a grip in the corner does the dragging instead.
  const byHandle = !hasHover && !overlay && !!dragHandleProps;
  const bodyDrag = !!dragHandleProps && !byHandle;
  const cardTasks = useMemo(
    () => tasks.filter((t) => t.card_id === card.id && !t.parent_id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [tasks, card.id],
  );
  const doneCount = cardTasks.filter((t) => t.completed_at).length;
  const money = !!card.money_mode;
  const total = useMemo(
    () => (money ? moneyTotal(cardTasks, getSubtasks) : 0),
    [money, cardTasks, getSubtasks],
  );
  // The amounts stand in one column, as wide as the longest of them.
  const moneyWidth = useMemo(() => {
    if (!money) return 0;
    let widest = formatMoney(total).length;
    const walk = (list) => list.forEach((t) => {
      const sum = taskMoney(t, getSubtasks);
      if (sum !== null) widest = Math.max(widest, formatMoney(sum).length);
      if (settings.showSubtasks) walk(getSubtasks(t.id));
    });
    walk(cardTasks);
    return widest;
  }, [money, total, cardTasks, getSubtasks, settings.showSubtasks]);
  const marks = cardLabels(card, boardLabels);
  const overdue = isOverdue(card.due_date);
  // Laid out by date, the column a card stands in already says when it is due.
  const showDue = !!card.due_date && !settings.hideDue;
  const folded = !!card.collapsed;
  // There is something to fold away only if the board is set to show it and
  // the card actually has it.
  const hasBody = (settings.showDescription && !!card.description?.trim())
    || (settings.showTasks && cardTasks.length > 0);
  const showFold = !overlay && hasBody && !!onToggleFold;
  const fill = cardFill(card.bg_color);
  const style = card.border_color || fill
    ? {
      ...(card.border_color ? { border: `1px solid ${card.border_color}` } : null),
      ...(fill ? { background: fill } : null),
    }
    : undefined;

  return (
    <article
      className={`kanban-card ${overdue ? 'kanban-card--overdue' : ''} ${showFold ? 'kanban-card--foldable' : ''} ${byHandle ? 'kanban-card--handled' : ''} ${overlay ? 'kanban-card--overlay' : ''}`}
      style={style}
      {...(bodyDrag ? dragHandleProps.attributes : {})}
      {...(bodyDrag ? dragHandleProps.listeners : {})}
      onPointerDown={(e) => {
        downAt.current = { x: e.clientX, y: e.clientY };
        if (bodyDrag) dragHandleProps.listeners?.onPointerDown?.(e);
      }}
      onClick={(e) => {
        const from = downAt.current;
        if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return;
        onOpen?.(card.id);
      }}
      onContextMenu={(e) => {
        if (!onContextMenu) return;
        e.preventDefault();
        onContextMenu(e, card);
      }}
    >
      {(showFold || byHandle) && (
        <div className="kanban-card__corner">
          {showFold && (
            <button
              type="button"
              className={`kanban-card__fold ${folded ? 'kanban-card__fold--shown' : ''}`}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseEnter={() => hasHover && setFoldHover(true)}
              onMouseLeave={() => hasHover && setFoldHover(false)}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFold(card.id, !folded);
              }}
              aria-label={folded ? 'Развернуть плашку' : 'Свернуть плашку'}
              title={folded ? 'Развернуть плашку' : 'Свернуть плашку'}
            >
              <img
                src={folded
                  ? (hasHover && foldHover ? downNavIcon : downIcon)
                  : (hasHover && foldHover ? upNavIcon : upIcon)}
                alt=""
              />
            </button>
          )}
          {byHandle && (
            <span
              className="kanban-card__grip"
              {...dragHandleProps.attributes}
              {...dragHandleProps.listeners}
              onClick={(e) => e.stopPropagation()}
              aria-label="Перетащить плашку"
            >
              <img src={dragIcon} alt="" />
            </span>
          )}
        </div>
      )}
      {(marks.length > 0 || showDue) && (
        <div className="kanban-card__tags">
          {marks.map((l) => (
            <span
              key={l.id}
              className="kanban-card__label"
              style={{ background: l.color, color: labelTextColor(l.color) }}
            >
              {l.title || 'Метка'}
            </span>
          ))}
          {showDue && (
            <span className={`kanban-card__due ${overdue ? 'kanban-card__due--overdue' : ''}`}>
              {formatDueDate(card.due_date)}
            </span>
          )}
        </div>
      )}
      {editing ? (
        <CardTitleEditor card={card} onCommit={onTitleCommit} onDone={onEditDone} />
      ) : (
        <div className="kanban-card__title" style={card.title_color ? { color: card.title_color } : undefined}>
          {card.title || 'Без названия'}
        </div>
      )}
      {!folded && settings.showDescription && card.description?.trim() && (
        <p className="kanban-card__desc">{card.description}</p>
      )}
      {!folded && settings.showTasks && cardTasks.length > 0 && (
        <ul
          className={`kanban-card__tasks ${money ? 'kanban-card__tasks--money' : ''}`}
          style={money ? { '--money-width': `${moneyWidth}ch` } : undefined}
        >
          {cardTasks.map((t) => (
            <CardTaskLine
              key={t.id}
              task={t}
              subtasks={getSubtasks}
              showSubtasks={settings.showSubtasks}
              onToggle={onToggleTask}
              money={money}
            />
          ))}
          {money && (
            <li className="kanban-card__task kanban-card__task--total">
              <span className="kanban-card__task-sum">{formatMoney(total)}</span>
              <span className="kanban-card__task-title">Итого</span>
            </li>
          )}
        </ul>
      )}
      {/* Folded, or with the task list turned off: how far along it is, or
          what it all comes to. */}
      {(!settings.crm || card.due_date) && (folded || !settings.showTasks) && cardTasks.length > 0 && (
        <div className="kanban-card__meta">
          {money ? `Итого ${formatMoney(total)}` : `${doneCount} из ${cardTasks.length}`}
        </div>
      )}
      {settings.crm ? (
        // A client: the next touch, ticked off right here, and what the deal is worth.
        (card.remind_date || card.amount != null) && (
          <div className="kanban-card__crm">
            {card.remind_date && (
              <div className={`kanban-card__remind kanban-card__remind--${reminderState(card.remind_date)}`}>
                {overlay ? <span className="crm-check" aria-hidden /> : (
                  <CrmCheck onPick={(el) => onDoneReminder?.(el, card)} />
                )}
                {formatReminder(card.remind_date, card.remind_time)}
              </div>
            )}
            {card.amount != null && <span className="kanban-card__amount">{formatMoney(Number(card.amount))}</span>}
          </div>
        )
      ) : card.remind_date && (
        <div className={`kanban-card__remind kanban-card__remind--${reminderState(card.remind_date)}`} title="Напоминание">
          <span className="kanban-card__remind-dot" aria-hidden />
          {formatReminder(card.remind_date, card.remind_time)}
        </div>
      )}
    </article>
  );
}

function SortableKanbanCard(props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.card.id,
    data: { type: 'card', card: props.card },
  });
  const style = isDragging
    ? { opacity: 0, transition }
    : { transform: CSS.Translate.toString(transform), transition };
  return (
    <div ref={setNodeRef} style={style} className="kanban-card-wrap">
      <KanbanCard {...props} dragHandleProps={{ attributes, listeners }} />
    </div>
  );
}

/**
 * The gap a card will drop into, drawn as a blue line once the pointer is over
 * it. The anchor takes no space of its own so the gaps don't stretch a column;
 * the hit area is a band reaching into the cards above and below it.
 */
function CardDropSlot({ columnId, index, tall = false, fill = false }) {
  const { isOver, setNodeRef } = useDroppable({ id: slotId(columnId, index) });
  const variant = fill ? 'kanban-slot--fill' : tall ? 'kanban-slot--tall' : '';
  return (
    <div className={`kanban-slot ${variant}`}>
      <div ref={setNodeRef} className={`kanban-slot__hit ${isOver ? 'kanban-slot__hit--over' : ''}`}>
        <div className="kanban-slot__line" aria-hidden />
      </div>
    </div>
  );
}

/**
 * The field a new card is typed into, in the place the card will take. Enter
 * files it away and leaves the field open, so a column can be filled with a
 * dozen ideas without ever opening a card.
 */
function CardComposer({ onSubmit, onClose }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const submit = () => {
    const title = text.trim();
    setText('');
    if (title) onSubmit(title);
  };

  return (
    <div className="kanban-composer">
      <textarea
        ref={ref}
        className="kanban-composer__input"
        rows={1}
        autoFocus
        value={text}
        placeholder="Название плашки"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            setText('');
            onClose();
          }
        }}
        onBlur={() => {
          submit();
          onClose();
        }}
      />
      <span className="kanban-composer__hint">Enter — добавить, Esc — закрыть</span>
    </div>
  );
}

function KanbanColumn({
  column, cards, width, settings, tasks, getSubtasks, boardLabels, onToggleTask,
  onOpenCard, onAddCard, onUpdateColumn, onDeleteColumn, onCardMenu, onToggleFold, hasHover,
  editingCardId, onTitleCommit, onEditDone, onDoneReminder,
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: column.id,
    data: { type: 'column', column },
  });
  // `null` while the title is only being shown; a string once it is edited,
  // which also keeps a rename by a collaborator from wiping what is typed.
  const [titleDraft, setTitleDraft] = useState(null);
  const editingTitle = titleDraft !== null;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [foldHover, setFoldHover] = useState(false);
  const [plusHover, setPlusHover] = useState(false);
  const [delHover, setDelHover] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [composing, setComposing] = useState(false);
  const colorBtnRef = useRef(null);
  const cardsElRef = useRef(null);
  const collapsed = !!column.collapsed;
  const stacked = !!settings.stacked;
  const accent = column.accent_color || DEFAULT_COLUMN_COLOR;
  const atStart = !!settings.atStart;

  // A column of a client base can hold thousands of cards: drawing them all
  // at once would stall the board, so they come a part at a time as the end
  // of the column scrolls near. Adding at the end needs the end in sight.
  const [shownCount, setShownCount] = useState(CARD_STEP);
  const moreRef = useRef(null);
  const shown = cards.length > shownCount && !(composing && !atStart) ? cards.slice(0, shownCount) : cards;
  const hidden = cards.length - shown.length;
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hidden) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShownCount((n) => n + CARD_STEP);
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hidden, shownCount]);

  const commitTitle = () => {
    if (titleDraft === null) return;
    const next = titleDraft.trim();
    setTitleDraft(null);
    if (next !== (column.title || '')) onUpdateColumn(column.id, { title: next });
  };

  // The composer stands at whichever end of the list new cards join, and the
  // column is scrolled there so it is in sight while typing.
  const scrollToComposer = () => {
    requestAnimationFrame(() => {
      const el = cardsElRef.current;
      if (el) el.scrollTop = atStart ? 0 : el.scrollHeight;
    });
  };

  const openComposer = () => {
    if (collapsed) onUpdateColumn(column.id, { collapsed: false });
    setComposing(true);
    scrollToComposer();
  };

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  };
  const grip = (
    <span className="kanban-column__grip" {...attributes} {...listeners} aria-label="Перетащить столбец">
      <img src={dragIcon} alt="" />
    </span>
  );

  // Folded away: a narrow strip with the title turned on its side. Cards can
  // still be dropped on it — they join the end of its list — so a column can be
  // used as a parking place without unfolding it first.
  if (collapsed) {
    return (
      <section
        ref={setNodeRef}
        style={style}
        className={`kanban-column kanban-column--collapsed ${stacked ? 'kanban-column--bar' : ''}`}
      >
        <button
          type="button"
          className="kanban-column__fold"
          onMouseEnter={() => hasHover && setFoldHover(true)}
          onMouseLeave={() => hasHover && setFoldHover(false)}
          onClick={() => {
            // The button that takes its place stands somewhere else, so the
            // pointer is no longer on anything: it starts out plain.
            setFoldHover(false);
            onUpdateColumn(column.id, { collapsed: false });
          }}
          aria-label="Развернуть столбец"
          title="Развернуть столбец"
        >
          {/* Stacked, a column opens downwards rather than sideways. */}
          <img src={unfoldIcon(stacked, hasHover && foldHover)} alt="" />
        </button>
        <button
          type="button"
          className="kanban-column__collapsed-title"
          onClick={() => onUpdateColumn(column.id, { collapsed: false })}
        >
          {column.title || 'Без названия'}
        </button>
        <span className="kanban-column__count">{cards.length}</span>
        {grip}
        <CardDropSlot columnId={column.id} index={cards.length} fill />
      </section>
    );
  }

  return (
    <section
      ref={setNodeRef}
      style={{ ...style, width: stacked ? '100%' : `${width}px` }}
      className="kanban-column"
    >
      <header className={`kanban-column__head ${paletteOpen ? 'kanban-column__head--pinned' : ''}`}>
        {editingTitle ? (
          <input
            className="kanban-column__title-input"
            value={titleDraft}
            autoFocus
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setTitleDraft(null);
            }}
          />
        ) : (
          <button type="button" className="kanban-column__title" onClick={() => setTitleDraft(column.title || '')}>
            {column.title || 'Без названия'}
          </button>
        )}
        {/* The tools sit over the end of the title instead of squeezing it. */}
        <span className="kanban-column__tools">
          <span className="kanban-column__count">{cards.length}</span>
          <span className="kanban-column__color-wrap">
            <button
              type="button"
              ref={colorBtnRef}
              className="kanban-column__color"
              style={{ background: accent }}
              onClick={() => setPaletteOpen((v) => !v)}
              aria-label="Цвет полоски"
              title="Цвет полоски"
            />
            {paletteOpen && (
              <ColorPalette
                anchor={colorBtnRef}
                value={column.accent_color}
                onPick={(c) => {
                  onUpdateColumn(column.id, { accent_color: c });
                  setPaletteOpen(false);
                }}
                onClose={() => setPaletteOpen(false)}
              />
            )}
          </span>
          <button
            type="button"
            className="kanban-column__icon-btn"
            onMouseEnter={() => hasHover && setFoldHover(true)}
            onMouseLeave={() => hasHover && setFoldHover(false)}
            onClick={() => {
              setFoldHover(false);
              onUpdateColumn(column.id, { collapsed: true });
            }}
            aria-label="Свернуть столбец"
            title="Свернуть столбец"
          >
            <img src={foldIcon(stacked, hasHover && foldHover)} alt="" />
          </button>
          <button
            type="button"
            className="kanban-column__icon-btn"
            onMouseEnter={() => hasHover && setPlusHover(true)}
            onMouseLeave={() => hasHover && setPlusHover(false)}
            onClick={openComposer}
            aria-label="Добавить плашку"
            title="Добавить плашку"
          >
            <img src={hasHover && plusHover ? plusNavIcon : plusIcon} alt="" />
          </button>
          <button
            type="button"
            className="kanban-column__icon-btn"
            onMouseEnter={() => hasHover && setDelHover(true)}
            onMouseLeave={() => hasHover && setDelHover(false)}
            onClick={() => setConfirmDelete(true)}
            aria-label="Удалить столбец"
            title="Удалить столбец"
          >
            <img src={hasHover && delHover ? deleteNavIcon : deleteIcon} alt="" />
          </button>
          {grip}
        </span>
      </header>
      <div className="kanban-column__strip" style={{ background: accent }} />

      {/* A press on the free part of a column starts a new card there. */}
      <div
        className="kanban-column__cards"
        ref={cardsElRef}
        onClick={(e) => {
          if (settings.quickAdd && e.target === e.currentTarget) openComposer();
        }}
      >
        {composing && atStart && (
          <CardComposer
            onSubmit={(title) => {
              onAddCard(column.id, title);
              scrollToComposer();
            }}
            onClose={() => setComposing(false)}
          />
        )}
        <SortableContext items={shown.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {shown.map((card, i) => (
            <div key={card.id}>
              <CardDropSlot columnId={column.id} index={i} />
              <SortableKanbanCard
                card={card}
                settings={settings}
                tasks={tasks}
                getSubtasks={getSubtasks}
                boardLabels={boardLabels}
                hasHover={hasHover}
                editing={editingCardId === card.id}
                onToggleTask={onToggleTask}
                onOpen={onOpenCard}
                onContextMenu={onCardMenu}
                onToggleFold={onToggleFold}
                onTitleCommit={onTitleCommit}
                onEditDone={onEditDone}
                onDoneReminder={onDoneReminder}
              />
            </div>
          ))}
        </SortableContext>
        <CardDropSlot columnId={column.id} index={shown.length} tall={cards.length === 0 && !composing} />
        {hidden > 0 && (
          <button
            type="button"
            ref={moreRef}
            className="kanban-column__more"
            onClick={() => setShownCount((n) => n + CARD_STEP * 5)}
          >
            Ещё {hidden}
          </button>
        )}
        {composing && !atStart && (
          <CardComposer
            onSubmit={(title) => {
              onAddCard(column.id, title);
              scrollToComposer();
            }}
            onClose={() => setComposing(false)}
          />
        )}
      </div>

      {confirmDelete && (
        <div className="dashboard__settings-overlay" onClick={() => setConfirmDelete(false)}>
          <div className="dashboard__settings-popup" onClick={(e) => e.stopPropagation()}>
            <div className="dashboard__settings-title">Удалить столбец?</div>
            <p className="dashboard__confirm-text">Плашки без даты вместе с задачами уйдут в архив. Плашки с датой останутся — они живут в столбцах с датами.</p>
            <div className="dashboard__settings-edit-actions">
              <button type="button" className="dashboard__settings-submit" onClick={() => setConfirmDelete(false)}>
                Отмена
              </button>
              <button
                type="button"
                className="dashboard__settings-delete"
                onClick={() => {
                  setConfirmDelete(false);
                  onDeleteColumn(column.id);
                }}
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * A column standing for one day rather than for a stage of work. It holds the
 * cards due that day, wherever they live on the board, and dropping a card on
 * it moves that day onto the card. Nothing can be dropped on the overdue one:
 * a date in the past is not something to plan for.
 */
function DateColumn({
  group, width, settings, tasks, getSubtasks, boardLabels,
  onToggleTask, onOpenCard, onAddCard, onCardMenu, onToggleFold, onClearReminder, onStarReminder, onDoneReminder,
  onMoveReminder, hasHover,
  editingCardId, onTitleCommit, onEditDone, onMoveToToday,
}) {
  const id = dateColumnId(group.key);
  const droppable = group.key !== OVERDUE_KEY;
  const { setNodeRef } = useDroppable({ id, disabled: !droppable });
  const [plusHover, setPlusHover] = useState(false);
  const [composing, setComposing] = useState(false);
  const cardsElRef = useRef(null);
  // Nothing is ever planned for a day that has already passed.
  const canAdd = droppable && !!onAddCard;
  const atStart = !!settings.atStart;

  const scrollToComposer = () => {
    requestAnimationFrame(() => {
      const el = cardsElRef.current;
      if (el) el.scrollTop = atStart ? 0 : el.scrollHeight;
    });
  };

  return (
    <section
      ref={setNodeRef}
      style={{ width: settings.stacked ? '100%' : `${width}px` }}
      className="kanban-column kanban-column--date"
    >
      <header className="kanban-column__head">
        <span className="kanban-column__title kanban-column__title--static">{group.title}</span>
        <span className="kanban-column__tools">
          {group.cards.length > 0 && <span className="kanban-column__count">{group.cards.length}</span>}
          {onMoveToToday && (group.cards.length > 0 || group.reminders.length > 0) && (
            <button
              type="button"
              className="kanban-column__icon-btn kanban-column__icon-btn--glyph"
              onClick={() => onMoveToToday(group)}
              aria-label="Перенести все просроченные на сегодня"
              title="Перенести все просроченные на сегодня"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                <path d="M3.5 10h17M8 3v4M16 3v4M9 15.25h6M13 13.25l2 2-2 2" />
              </svg>
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              className="kanban-column__icon-btn"
              onMouseEnter={() => hasHover && setPlusHover(true)}
              onMouseLeave={() => hasHover && setPlusHover(false)}
              onClick={() => {
                setComposing(true);
                scrollToComposer();
              }}
              aria-label="Добавить плашку на этот день"
              title="Добавить плашку на этот день"
            >
              <img src={hasHover && plusHover ? plusNavIcon : plusIcon} alt="" />
            </button>
          )}
        </span>
      </header>
      <div className="kanban-column__strip" style={{ background: group.accent }} />
      <div className="kanban-column__cards" ref={cardsElRef}>
        {composing && atStart && (
          <CardComposer
            onSubmit={(title) => {
              onAddCard(group.key, title);
              scrollToComposer();
            }}
            onClose={() => setComposing(false)}
          />
        )}
        <SortableContext items={group.cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {group.cards.map((card, i) => (
            <div key={card.id}>
              {droppable && <CardDropSlot columnId={id} index={i} />}
              <SortableKanbanCard
                card={card}
                settings={settings}
                tasks={tasks}
                getSubtasks={getSubtasks}
                boardLabels={boardLabels}
                hasHover={hasHover}
                editing={editingCardId === card.id}
                onToggleTask={onToggleTask}
                onOpen={onOpenCard}
                onContextMenu={onCardMenu}
                onToggleFold={onToggleFold}
                onTitleCommit={onTitleCommit}
                onEditDone={onEditDone}
                onDoneReminder={onDoneReminder}
              />
            </div>
          ))}
        </SortableContext>
        {droppable && <CardDropSlot columnId={id} index={group.cards.length} />}
        {composing && !atStart && (
          <CardComposer
            onSubmit={(title) => {
              onAddCard(group.key, title);
              scrollToComposer();
            }}
            onClose={() => setComposing(false)}
          />
        )}
        {group.reminders.length > 0 && (
          <DayReminders
            cards={group.reminders}
            withDate={group.key === OVERDUE_KEY}
            flush={group.cards.length === 0 && !composing}
            crm={!!settings.crm}
            onOpen={onOpenCard}
            onClear={onClearReminder}
            onStar={onStarReminder}
            onDone={onDoneReminder}
            onMove={onMoveReminder}
          />
        )}
      </div>
    </section>
  );
}

/** The star of a favourite reminder, in the colour of the text around it. */
export function StarGlyph({ filled = false, className = '' }) {
  return (
    <svg className={className} width="12" height="12" viewBox="0 0 24 24" aria-hidden>
      <path
        d="M11.28 3.45c.23-.46.35-.7.5-.77a.5.5 0 0 1 .43 0c.16.07.27.3.5.77l2.19 4.43c.07.14.1.2.15.26a.5.5 0 0 0 .16.11c.06.03.14.04.3.07l4.89.71c.51.08.77.11.89.24a.5.5 0 0 1 .13.41c-.02.17-.21.36-.58.72l-3.54 3.45c-.11.1-.17.16-.2.22a.5.5 0 0 0-.06.18c-.01.08 0 .15.03.3l.84 4.87c.09.51.13.77.05.92a.5.5 0 0 1-.35.25c-.17.03-.4-.09-.86-.33l-4.37-2.3c-.14-.07-.2-.1-.28-.12a.5.5 0 0 0-.19 0c-.07.01-.14.05-.28.12l-4.37 2.3c-.46.24-.69.36-.86.33a.5.5 0 0 1-.35-.25c-.08-.15-.04-.41.05-.92l.84-4.87c.03-.15.04-.22.03-.3a.5.5 0 0 0-.06-.18c-.04-.06-.09-.12-.2-.22L3.16 10.4c-.37-.36-.56-.55-.58-.72a.5.5 0 0 1 .13-.41c.12-.13.38-.16.89-.24l4.89-.71c.15-.02.23-.03.3-.07a.5.5 0 0 0 .16-.11c.05-.05.08-.12.15-.26l2.18-4.43Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Days ahead to the Monday of the next week: a week from a Monday, one from a Sunday. */
const daysToNextMonday = () => 7 - ((new Date().getDay() + 6) % 7);

/** What a right click on a reminder offers: putting it off by a day or two, or to next week, or taking it off. */
function ReminderContextMenu({ at, onMove, onClear, onClose }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`;
    el.style.visibility = 'visible';
  }, [at]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const item = (icon, label, onClick, extra = '') => (
    <button
      type="button"
      className={`dashboard__context-menu-item ${extra}`}
      onClick={() => {
        onClick();
        onClose();
      }}
    >
      <img src={icon} alt="" className="dashboard__context-menu-item-icon" />
      <span>{label}</span>
    </button>
  );

  // Portalled out of the page, but its events still bubble through the board
  // it is rendered in: none of them should open a card or pan the board.
  const stop = (e) => e.stopPropagation();
  return createPortal(
    <div onPointerDown={stop} onClick={stop} onContextMenu={stop}>
      <div
        className="dashboard__context-menu-backdrop"
        aria-hidden
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        className="dashboard__context-menu kanban-menu"
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        {item(zavtraIcon, 'Перенести на завтра', () => onMove(dueInDays(1)))}
        {item(calIcon, 'Перенести на послезавтра', () => onMove(dueInDays(2)))}
        {item(calendarIcon, 'Перенести на пн следующей недели', () => onMove(dueInDays(daysToNextMonday())))}
        <div className="dashboard__context-menu-separator" aria-hidden />
        {item(deleteDangerIcon, 'Удалить', onClear, 'dashboard__context-menu-item--danger')}
      </div>
    </div>,
    document.body,
  );
}

/**
 * The reminders of a day, under its cards. They are not cards themselves —
 * only a note of what to think of and when — so they are drawn as plain lines:
 * the coloured dot of the reminder, its time, and the card it belongs to,
 * which a press opens. The cross takes the reminder off once it is dealt with.
 * On a CRM board these are the clients to get back to that day: the dot is the
 * box that ticks the task off, and the cross gives way to the chat. Any of
 * them can be starred: its star then stays lit and the line goes to the top
 * of the day. A comment on the reminder goes under its text, in its colour.
 * `flush` when the day has no cards above them to keep apart from.
 */
function DayReminders({ cards, withDate, flush = false, crm = false, onOpen, onClear, onStar, onDone, onMove }) {
  const [menu, setMenu] = useState(null);
  return (
    <div className={`kanban-reminders ${flush ? 'kanban-reminders--flush' : ''}`}>
      {menu && (
        <ReminderContextMenu
          at={menu.at}
          onMove={(date) => onMove?.(menu.card.id, date)}
          onClear={() => onClear?.(menu.card.id)}
          onClose={() => setMenu(null)}
        />
      )}
      <div className="kanban-reminders__head">Напоминания</div>
      <ul className="kanban-reminders__list">
        {cards.map((card) => {
          const time = shortTime(card.remind_time);
          const starred = !!card.remind_starred;
          return (
            <li
              key={card.id}
              className={`kanban-reminder kanban-reminder--${reminderState(card.remind_date)} ${crm ? 'kanban-reminder--crm' : ''} ${starred ? 'kanban-reminder--starred' : ''}`}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu({ card, at: { x: e.clientX, y: e.clientY } });
              }}
            >
              {crm && <CrmCheck className="kanban-reminder__check" onPick={(el) => onDone?.(el, card)} />}
              <button type="button" className="kanban-reminder__main" onClick={() => onOpen?.(card.id)}>
                {!crm && <span className="kanban-reminder__dot" aria-hidden />}
                <span className="kanban-reminder__text">
                  {withDate ? (
                    <span className="kanban-reminder__when">
                      {formatDueDate(card.remind_date)}
                      {time && <> • <span className="kanban-reminder__time">{time}</span></>}
                    </span>
                  ) : time && (
                    <span className="kanban-reminder__when kanban-reminder__time">{time}</span>
                  )}
                  <span className="kanban-reminder__title">{card.title || 'Без названия'}</span>
                  {card.remind_note && (
                    <span
                      className="kanban-reminder__note"
                      style={card.remind_note_color ? { color: card.remind_note_color } : undefined}
                    >
                      {card.remind_note}
                    </span>
                  )}
                </span>
              </button>
              {onStar && (
                <button
                  type="button"
                  className="kanban-reminder__fav"
                  onClick={() => onStar(card)}
                  aria-pressed={starred}
                  aria-label={starred ? 'Убрать из избранного' : 'В избранное'}
                  title={starred ? 'Убрать из избранного' : 'В избранное'}
                >
                  <StarGlyph filled={starred} />
                </button>
              )}
              {crm ? (
                <ContactButton card={card} className="kanban-reminder__reach" />
              ) : (
                <button
                  type="button"
                  className="kanban-reminder__clear"
                  onClick={() => onClear?.(card.id)}
                  aria-label="Убрать напоминание"
                  title="Убрать напоминание"
                >
                  <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden>
                    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * A list opening beside a menu row, to its right unless the window ends there.
 * It is put next to the menu rather than inside it so that the menu can keep
 * scrolling on its own without cutting the list off.
 */
function MenuFlyout({ anchor, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const at = anchor.current;
    if (!el || !at) return;
    const box = at.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const right = box.right - 2;
    el.style.left = `${right + w > window.innerWidth - 8 ? Math.max(8, box.left - w + 2) : right}px`;
    el.style.top = `${Math.max(8, Math.min(box.top - 4, window.innerHeight - h - 8))}px`;
    el.style.visibility = 'visible';
  }, [anchor]);
  return createPortal(<div ref={ref} className="kanban-menu__flyout">{children}</div>, document.body);
}

/** A menu row that has a list of its own: it comes out on hover and on tap. */
function MenuBranch({ icon, label, open, hover, onOpen, onToggle, children }) {
  const ref = useRef(null);
  return (
    <>
      <button
        type="button"
        ref={ref}
        className={`dashboard__context-menu-item ${open ? 'dashboard__context-menu-item--open' : ''}`}
        onMouseEnter={hover ? onOpen : undefined}
        onClick={onToggle}
      >
        <img src={icon} alt="" className="dashboard__context-menu-item-icon" />
        <span>{label}</span>
        <img src={rightIcon} alt="" className="kanban-menu__arrow" />
      </button>
      {open && <MenuFlyout anchor={ref}>{children}</MenuFlyout>}
    </>
  );
}

/**
 * Right-click menu of a card. Everything that is done to a card often enough
 * to not be worth opening it for: the colour of its outline and of its title,
 * a quick go at the title itself, its due date, its labels, a copy of it, the
 * column it lives in, and getting rid of it. What needs a list of its own
 * opens to the side, under the pointer that asked for it.
 */
function CardContextMenu({
  card, at, columns, cardsByColumn, boardLabels, boardTargets = [], crm = false,
  onUpdate, onDuplicate, onDelete, onMove, onMoveToBoard, onOpen, onQuickEdit, onComplete, onClose,
}) {
  const ref = useRef(null);
  const hasHover = useMediaQuery('(hover: hover)');
  // Which of the three side lists is out, if any.
  const [flyout, setFlyout] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // The reminder picker and the form that ticks it off take the place of the
  // menu rather than opening beside it.
  const [remindOpen, setRemindOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const pickerRef = useRef(null);
  // On a CRM board a card with a date is a task of that day, not a client: it
  // gets its date to change and none of the touches.
  const dayTask = crm && !!card.due_date;
  const client = crm && !dayTask;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`;
    el.style.visibility = 'visible';
  }, [at, remindOpen, doneOpen]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** A plain row, as used inside the side lists. */
  const row = (icon, label, onClick, extra = '') => (
    <button type="button" className={`dashboard__context-menu-item ${extra}`} onClick={onClick}>
      <img src={icon} alt="" className="dashboard__context-menu-item-icon" />
      <span>{label}</span>
    </button>
  );

  const showFlyout = (key) => {
    setFlyout(key);
    setPickerOpen(false);
  };

  /** A row of the menu itself: hovering it puts away whatever list is out. */
  const item = (icon, label, onClick, extra = '') => (
    <button
      type="button"
      className={`dashboard__context-menu-item ${extra}`}
      onMouseEnter={hasHover ? () => showFlyout(null) : undefined}
      onClick={onClick}
    >
      <img src={icon} alt="" className="dashboard__context-menu-item-icon" />
      <span>{label}</span>
    </button>
  );

  const branch = (key, icon, label, content) => (
    <MenuBranch
      icon={icon}
      label={label}
      open={flyout === key}
      hover={hasHover}
      onOpen={() => { if (flyout !== key) showFlyout(key); }}
      onToggle={() => showFlyout(flyout === key ? null : key)}
    >
      {content}
    </MenuBranch>
  );

  const swatches = (value, onPick, none) => (
    <div className="kanban-menu__colors" onMouseEnter={hasHover ? () => showFlyout(null) : undefined}>
      <span className="kanban-menu__colors-title">{none.of}</span>
      <span className="dashboard__context-menu-colors">
        <span
          className={`dashboard__context-menu-color-wrap ${!value ? 'dashboard__context-menu-color-wrap--selected' : ''}`}
          style={{ '--swatch-color': none.swatch }}
        >
          <button
            type="button"
            className={`dashboard__context-menu-color ${none.className}`}
            style={none.style}
            onClick={() => onPick(null)}
            aria-label={none.label}
            title={none.label}
          />
        </span>
        {QUICK_COLORS.map((c) => {
          const selected = (value || '').toLowerCase() === c.toLowerCase();
          return (
            <span
              key={c}
              className={`dashboard__context-menu-color-wrap ${selected ? 'dashboard__context-menu-color-wrap--selected' : ''}`}
              style={{ '--swatch-color': c }}
            >
              <button
                type="button"
                className="dashboard__context-menu-color"
                style={{ background: c }}
                onClick={() => onPick(c)}
                aria-label={`${none.of} ${c}`}
                title={none.of}
              />
            </span>
          );
        })}
      </span>
    </div>
  );

  const labelIds = card.label_ids || [];

  const shell = (content) => createPortal(
    <>
      <div className="dashboard__context-menu-backdrop" aria-hidden onClick={onClose} />
      <div
        ref={ref}
        className="dashboard__context-menu kanban-menu"
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {content}
      </div>
    </>,
    document.body,
  );

  if (remindOpen) {
    return shell(
      <KanbanReminderPicker
        date={card.remind_date}
        time={card.remind_time}
        onBack={() => setRemindOpen(false)}
        onApply={({ date, time }) => { onUpdate(card.id, { remind_date: date, remind_time: time }); onClose(); }}
        onClear={card.remind_date
          ? () => { onUpdate(card.id, { remind_date: null, remind_time: null }); onClose(); }
          : null}
      />,
    );
  }

  if (doneOpen && card.remind_date) {
    return shell(
      <CrmDoneForm
        onBack={() => setDoneOpen(false)}
        onSubmit={(result) => { onComplete(card, result); onClose(); }}
      />,
    );
  }

  return shell(
    <>
      {swatches(card.border_color, (c) => onUpdate(card.id, { border_color: c }), {
        label: 'Без обводки',
        of: 'Цвет обводки',
        className: 'kanban-menu__color--none',
        swatch: 'var(--border-strong)',
      })}
      {swatches(card.title_color, (c) => onUpdate(card.id, { title_color: c }), {
        label: 'Обычный цвет текста',
        of: 'Цвет текста',
        className: '',
        style: { background: 'var(--text-strong)' },
        swatch: 'var(--text-strong)',
      })}
      {swatches(card.bg_color, (c) => onUpdate(card.id, { bg_color: c }), {
        label: 'Обычный фон',
        of: 'Цвет фона плашки',
        className: 'kanban-menu__color--none',
        swatch: 'var(--border-strong)',
      })}
      {item(lineHeightIcon, 'Быстрое редактирование', () => { onQuickEdit(card.id); onClose(); })}
      {item(editIcon, 'Открыть', () => { onOpen(card.id); onClose(); })}
      {!crm && (
        <button
          type="button"
          className="dashboard__context-menu-item"
          onMouseEnter={hasHover ? () => showFlyout(null) : undefined}
          onClick={() => { onUpdate(card.id, { money_mode: !card.money_mode }); onClose(); }}
        >
          <img src={moneyIcon} alt="" className="dashboard__context-menu-item-icon" />
          <span>Режим «Деньги»</span>
          {card.money_mode && <span className="kanban-menu__check" aria-hidden>✓</span>}
        </button>
      )}
      <div className="dashboard__context-menu-separator" aria-hidden />

      {client && card.remind_date && item(checkIcon, 'Выполнено…', () => { showFlyout(null); setDoneOpen(true); })}
      {!client && branch('due', calIcon, card.due_date ? `${dayTask ? 'Дата' : 'Срок'}: ${formatDueDate(card.due_date)}` : 'Срок…', (
        <>
          {row(starIcon, 'Сегодня', () => { onUpdate(card.id, { due_date: dueInDays(0) }); onClose(); })}
          {row(zavtraIcon, 'Завтра', () => { onUpdate(card.id, { due_date: dueInDays(1) }); onClose(); })}
          {row(calIcon, 'Через неделю', () => { onUpdate(card.id, { due_date: dueInDays(7) }); onClose(); })}
          <button
            type="button"
            ref={pickerRef}
            className="dashboard__context-menu-item"
            onClick={() => setPickerOpen((v) => !v)}
          >
            <img src={calendarIcon} alt="" className="dashboard__context-menu-item-icon" />
            <span>Указать дату</span>
          </button>
          {card.due_date && !dayTask && row(closeIcon, 'Убрать срок', () => { onUpdate(card.id, { due_date: null }); onClose(); })}
          {pickerOpen && (
            <Popover
              anchor={pickerRef}
              align="left"
              className="kanban-pop--calendar"
              onClose={() => setPickerOpen(false)}
            >
              <CalendarPopover
                value={card.due_date || null}
                onChange={(dateStr) => onUpdate(card.id, { due_date: dateStr })}
                onClose={() => { setPickerOpen(false); onClose(); }}
              />
            </Popover>
          )}
        </>
      ))}
      {!dayTask && item(
        notificationIcon,
        card.remind_date
          ? `${crm ? 'Следующее' : 'Напоминание'}: ${formatReminder(card.remind_date, card.remind_time)}`
          : (crm ? 'Следующее касание…' : 'Напоминание…'),
        () => { showFlyout(null); setRemindOpen(true); },
      )}

      {branch('labels', tagIcon, labelIds.length ? `Метки: ${labelIds.length}` : 'Метки…', (
        <>
          {boardLabels.length === 0 && (
            <div className="kanban-menu__empty">Метки создаются в плашке</div>
          )}
          {boardLabels.map((l) => {
            const on = labelIds.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                className="dashboard__context-menu-item"
                onClick={() => onUpdate(card.id, {
                  label_ids: on ? labelIds.filter((x) => x !== l.id) : [...labelIds, l.id],
                })}
              >
                <span className="kanban-menu__dot" style={{ background: l.color }} aria-hidden />
                <span>{l.title || 'Метка'}</span>
                {on && <span className="kanban-menu__check" aria-hidden>✓</span>}
              </button>
            );
          })}
        </>
      ))}

      <div className="dashboard__context-menu-separator" aria-hidden />
      {item(layersIcon, 'Скопировать', () => { onDuplicate(card); onClose(); })}

      {boardTargets.length > 0 && branch('board', kanbanIcon, 'Переместить на другую доску…', (
        boardTargets.map((b) => (
          <button
            key={b.id}
            type="button"
            className="dashboard__context-menu-item"
            disabled={!b.ready}
            title={b.ready ? undefined : 'В этой доске ещё нет столбцов'}
            onClick={() => { onMoveToBoard(card.id, b.id); onClose(); }}
          >
            <img src={kanbanIcon} alt="" className="dashboard__context-menu-item-icon" />
            <span>{b.title || 'Без названия'}</span>
          </button>
        ))
      ))}

      {branch('move', horizontalIcon, 'Переместить в столбец…', (
        columns.map((c) => (
          <button
            key={c.id}
            type="button"
            className="dashboard__context-menu-item"
            disabled={c.id === card.column_id}
            onClick={() => {
              onMove(card.id, c.id, (cardsByColumn.get(c.id) || []).filter((x) => x.id !== card.id).length);
              onClose();
            }}
          >
            <span className="kanban-menu__dot" style={{ background: c.accent_color || DEFAULT_COLUMN_COLOR }} aria-hidden />
            <span>{c.title || 'Без названия'}</span>
            {c.id === card.column_id && <span className="kanban-menu__check" aria-hidden>✓</span>}
          </button>
        ))
      ))}

      {item(deleteDangerIcon, 'Удалить', () => { onDelete(card.id); onClose(); }, 'dashboard__context-menu-item--danger')}
    </>,
  );
}

/** The nearest width the board can actually take. */
function snapColumnWidth(value) {
  const clamped = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, value));
  return Math.round(clamped / COLUMN_WIDTH_STEP) * COLUMN_WIDTH_STEP;
}

function BoardSettingsModal({ board, onChange, onClose }) {
  const crm = !!board.kanban_crm;
  // Steps come in bursts, so the width is only saved once it has stood still
  // for a moment; the board behind the modal still follows along.
  const [widthDraft, setWidthDraft] = useState(null);
  // Not null while the number is being typed over.
  const [typed, setTyped] = useState(null);
  const saveTimer = useRef(null);
  useEffect(() => () => clearTimeout(saveTimer.current), []);
  const width = widthDraft ?? board.kanban_column_width ?? 280;

  const applyWidth = (value) => {
    const next = snapColumnWidth(value);
    if (next === width) return;
    setWidthDraft(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      setWidthDraft(null);
      onChange({ kanban_column_width: next });
    }, 400);
  };

  const commitTyped = () => {
    const value = parseInt((typed ?? '').replace(/[^\d]/g, ''), 10);
    setTyped(null);
    if (Number.isFinite(value)) applyWidth(value);
  };

  // The touches a day, saved the same way: after the steps settle.
  const [planDraft, setPlanDraft] = useState(null);
  const [planTyped, setPlanTyped] = useState(null);
  const planTimer = useRef(null);
  useEffect(() => () => clearTimeout(planTimer.current), []);
  const plan = planDraft ?? board.kanban_crm_day_plan ?? null;
  const applyPlan = (value, now = false) => {
    const next = value == null ? null : Math.max(1, Math.min(MAX_DAY_PLAN, Math.round(value)));
    if (next === plan) return;
    setPlanDraft(next);
    clearTimeout(planTimer.current);
    const save = () => {
      setPlanDraft(null);
      onChange({ kanban_crm_day_plan: next });
    };
    if (now) save();
    else planTimer.current = setTimeout(save, 400);
  };
  const commitPlanTyped = () => {
    const value = parseInt((planTyped ?? '').replace(/[^\d]/g, ''), 10);
    setPlanTyped(null);
    if (Number.isFinite(value) && value > 0) applyPlan(value, true);
  };

  return (
    <div className="dashboard__settings-overlay" onClick={onClose}>
      <div className="dashboard__settings-popup dashboard__settings-popup--main" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="dashboard__settings-head">
          <span className="dashboard__settings-heading">Настройки доски</span>
          <button type="button" className="dashboard__settings-close" onClick={onClose} aria-label="Закрыть">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="dashboard__settings-group">
          <div className="dashboard__settings-title">Режим доски</div>
          <div className="dashboard__settings-row kanban-settings__pair">
            {[
              { id: false, label: 'Задачи' },
              { id: true, label: 'CRM' },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                className={`kanban-settings__choice ${crm === o.id ? 'kanban-settings__choice--on' : ''}`}
                onClick={() => { if (crm !== o.id) onChange({ kanban_crm: o.id }); }}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="kanban-settings__hint">
            {crm
              ? 'Плашка — это клиент: телефон, мессенджер и история касаний вместо задач. Напоминание — следующее касание, его отметка — выполненная задача.'
              : 'Плашки держат списки задач. В режиме CRM плашка становится клиентом с историей касаний.'}
          </p>
        </div>

        {crm && (
          <div className="dashboard__settings-group">
            <div className="dashboard__settings-title">План касаний на день</div>
            {plan == null ? (
              <div className="dashboard__settings-row">
                <button type="button" className="kanban-settings__choice" onClick={() => applyPlan(DEFAULT_DAY_PLAN, true)}>
                  Поставить план
                </button>
              </div>
            ) : (
              <div className="dashboard__settings-row kanban-settings__plan">
                <div className="kanban-settings__stepper">
                  <button
                    type="button"
                    className="kanban-settings__step"
                    onClick={() => applyPlan(plan - 1)}
                    disabled={plan <= 1}
                    aria-label="Меньше"
                  >
                    −
                  </button>
                  {planTyped !== null ? (
                    <input
                      className="kanban-settings__value kanban-settings__value--input"
                      value={planTyped}
                      autoFocus
                      inputMode="numeric"
                      onChange={(e) => setPlanTyped(e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={commitPlanTyped}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') setPlanTyped(null);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="kanban-settings__value"
                      onClick={() => setPlanTyped(String(plan))}
                      title={`От 1 до ${MAX_DAY_PLAN}`}
                    >
                      {plan}
                    </button>
                  )}
                  <button
                    type="button"
                    className="kanban-settings__step"
                    onClick={() => applyPlan(plan + 1)}
                    disabled={plan >= MAX_DAY_PLAN}
                    aria-label="Больше"
                  >
                    +
                  </button>
                </div>
                <button type="button" className="kanban-settings__plan-off" onClick={() => applyPlan(null, true)}>
                  Убрать план
                </button>
              </div>
            )}
            <p className="kanban-settings__hint">
              {plan == null
                ? 'С планом в левом нижнем углу доски появятся два столбика: синий — план, зелёный — касания за сегодня.'
                : 'Синий столбик — план, зелёный — клиенты, с которыми сегодня было касание: каждый считается раз в день, как в статистике.'}
            </p>
          </div>
        )}

        <div className="dashboard__settings-group">
          <div className="dashboard__settings-title">Ширина столбцов</div>
          <div className="dashboard__settings-row kanban-settings__stepper">
            <button
              type="button"
              className="kanban-settings__step"
              onClick={() => applyWidth(width - COLUMN_WIDTH_STEP)}
              disabled={width <= MIN_COLUMN_WIDTH}
              aria-label="Уже"
            >
              −
            </button>
            {typed !== null ? (
              <input
                className="kanban-settings__value kanban-settings__value--input"
                value={typed}
                autoFocus
                inputMode="numeric"
                onChange={(e) => setTyped(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={commitTyped}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') setTyped(null);
                }}
              />
            ) : (
              <button
                type="button"
                className="kanban-settings__value"
                onClick={() => setTyped(String(width))}
                title={`От ${MIN_COLUMN_WIDTH} до ${MAX_COLUMN_WIDTH} px`}
              >
                {width} px
              </button>
            )}
            <button
              type="button"
              className="kanban-settings__step"
              onClick={() => applyWidth(width + COLUMN_WIDTH_STEP)}
              disabled={width >= MAX_COLUMN_WIDTH}
              aria-label="Шире"
            >
              +
            </button>
          </div>
        </div>

        <div className="dashboard__settings-group">
          <div className="dashboard__settings-title">Что показывать на плашке</div>
          <label className="dashboard__settings-check">
            <input
              type="checkbox"
              checked={board.kanban_show_description !== false}
              onChange={(e) => onChange({ kanban_show_description: e.target.checked })}
            />
            <span>Описание</span>
          </label>
          {!crm && (
            <label className="dashboard__settings-check">
              <input
                type="checkbox"
                checked={board.kanban_show_tasks !== false}
                onChange={(e) => onChange({ kanban_show_tasks: e.target.checked })}
              />
              <span>Задачи</span>
            </label>
          )}
          {!crm && board.kanban_show_tasks !== false && (
            <label className="dashboard__settings-check">
              <input
                type="checkbox"
                checked={!!board.kanban_show_subtasks}
                onChange={(e) => onChange({ kanban_show_subtasks: e.target.checked })}
              />
              <span>Подзадачи</span>
            </label>
          )}
        </div>

        <div className="dashboard__settings-group">
          <div className="dashboard__settings-title">Создание плашек</div>
          <div className="dashboard__settings-row kanban-settings__pair">
            {[
              { id: 'start', label: 'В начало списка' },
              { id: 'end', label: 'В конец списка' },
            ].map((o) => (
              <button
                key={o.id}
                type="button"
                className={`kanban-settings__choice ${newCardPosition(board) === o.id ? 'kanban-settings__choice--on' : ''}`}
                onClick={() => onChange({ kanban_new_card_position: o.id })}
              >
                {o.label}
              </button>
            ))}
          </div>
          <label className="dashboard__settings-check">
            <input
              type="checkbox"
              checked={board.kanban_quick_add !== false}
              onChange={(e) => onChange({ kanban_quick_add: e.target.checked })}
            />
            <span>Поле для новой плашки по клику на пустое место</span>
          </label>
        </div>

        <div className="dashboard__settings-group">
          <div className="dashboard__settings-title">Мобильная версия</div>
          <label className="dashboard__settings-check">
            <input
              type="checkbox"
              checked={!!board.kanban_mobile_single}
              onChange={(e) => onChange({ kanban_mobile_single: e.target.checked })}
            />
            <span>В один столбец</span>
          </label>
          <p className="kanban-settings__hint">
            На телефоне столбцы встают друг под другом во всю ширину экрана.
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Everything lately thrown off the board. A deleted card is not gone at once:
 * it waits here for its 30 days, so a card cleared away in a hurry — with its
 * description and its whole task list — can still be brought back. From here
 * it can also be seen off for good.
 */
function ArchiveModal({ cards, columns, canRestore, onRestore, onPurge, onPurgeAll, onClose }) {
  // The card being asked about, or 'all' for the whole archive.
  const [asking, setAsking] = useState(null);

  const whence = (card) => {
    const column = columns.find((c) => c.id === card.archived_column_id);
    return column ? `Из «${column.title || 'Без названия'}»` : 'Столбца больше нет';
  };

  return (
    <div className="dashboard__settings-overlay" onClick={onClose}>
      <div
        className="dashboard__settings-popup dashboard__settings-popup--main kanban-archive"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dashboard__settings-head">
          <span className="dashboard__settings-heading">Архив</span>
          <button type="button" className="dashboard__settings-close" onClick={onClose} aria-label="Закрыть">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <p className="kanban-archive__note">
          {`Удалённые плашки хранятся ${ARCHIVE_DAYS} дней вместе со своими задачами, потом удаляются навсегда.`}
        </p>

        {cards.length === 0 ? (
          <p className="kanban-archive__empty">Архив пуст.</p>
        ) : (
          <ul className="kanban-archive__list">
            {cards.map((card) => (
              <li key={card.id} className="kanban-archive__row">
                <span className="kanban-archive__text">
                  <span className="kanban-archive__title">{card.title || 'Без названия'}</span>
                  <span className="kanban-archive__meta">
                    {`${whence(card)} · ${formatStamp(card.deleted_at)} · ${archiveDaysLeft(card.deleted_at, ARCHIVE_DAYS)}`}
                  </span>
                </span>
                {asking === card.id ? (
                  <span className="kanban-archive__actions">
                    <button
                      type="button"
                      className="kanban-archive__danger"
                      onClick={() => {
                        setAsking(null);
                        onPurge(card.id);
                      }}
                    >
                      Удалить навсегда
                    </button>
                    <button type="button" className="kanban-archive__plain" onClick={() => setAsking(null)}>
                      Отмена
                    </button>
                  </span>
                ) : (
                  <span className="kanban-archive__actions">
                    <button
                      type="button"
                      className="kanban-archive__plain"
                      onClick={() => onRestore(card.id)}
                      disabled={!canRestore}
                      title={canRestore ? 'Вернуть на доску' : 'Сначала нужен хотя бы один столбец'}
                    >
                      Восстановить
                    </button>
                    <button
                      type="button"
                      className="kanban-archive__icon"
                      onClick={() => setAsking(card.id)}
                      aria-label="Удалить навсегда"
                      title="Удалить навсегда"
                    >
                      <img src={deleteDangerIcon} alt="" />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {cards.length > 0 && (
          <div className="kanban-archive__foot">
            {asking === 'all' ? (
              <>
                <button
                  type="button"
                  className="kanban-archive__danger"
                  onClick={() => {
                    setAsking(null);
                    onPurgeAll();
                  }}
                >
                  {`Удалить навсегда: ${cards.length}`}
                </button>
                <button type="button" className="kanban-archive__plain" onClick={() => setAsking(null)}>
                  Отмена
                </button>
              </>
            ) : (
              <button type="button" className="kanban-archive__plain" onClick={() => setAsking('all')}>
                Очистить архив
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A kanban board: columns of cards, each card a small window into its own
 * description and task list. Cards are dragged inside a column and between
 * columns; columns are dragged by the grip in their header. The strip of
 * columns is scrolled sideways with shift and the wheel, or by dragging the
 * board itself by any free spot.
 */
export function KanbanView({
  board, columns, cards, archived = [], labels, tasks, getSubtasks,
  addColumn, updateColumn, deleteColumn, reorderColumns,
  addCard, updateCard, deleteCard, restoreCard, purgeCard, purgeArchive, duplicateCard,
  moveCard, moveCardToBoard, boards = [], planDay,
  dateFilter: savedDateFilter = null, onDateFilterChange,
  onToggleTask, onOpenCard, onUpdateBoard,
  touches = [], touchesLoaded = false, onCompleteReminder, cardOpen = false,
}) {
  const hasHover = useMediaQuery('(hover: hover)');
  const crm = !!board.kanban_crm;
  // The reminder being ticked off, and the circle its form hangs from.
  const [doneFor, setDoneFor] = useState(null); // { cardId, anchor }
  const [statsOpen, setStatsOpen] = useState(false);
  const statsBtnRef = useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsHover, setSettingsHover] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveHover, setArchiveHover] = useState(false);
  const [plusHover, setPlusHover] = useState(false);
  const [filterHover, setFilterHover] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterIds, setFilterIds] = useState([]);
  const [dateHover, setDateHover] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  // The card whose title is being typed over right on the board.
  const [editingCardId, setEditingCardId] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [cardMenu, setCardMenu] = useState(null); // { x, y, card }
  const filterBtnRef = useRef(null);
  const dateBtnRef = useRef(null);
  const boardRef = useRef(null);
  const pan = useRef(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // One of the DATE_FILTERS ids, or null while the board is laid out by stage.
  const dateFilter = DATE_FILTERS.some((f) => f.id === savedDateFilter) ? savedDateFilter : null;

  // The other kanban boards a card can be handed over to. One without a column
  // of its own has nowhere to put it, and is offered but not enabled.
  const boardTargets = useMemo(() => boards
    .filter((b) => b.id !== board.id)
    .map((b) => ({ id: b.id, title: b.title, ready: columns.some((c) => c.board_id === b.id) })),
  [boards, board.id, columns]);

  const pickDateFilter = (id) => {
    onDateFilterChange?.(board.id, id);
    setDateOpen(false);
  };

  const boardColumns = useMemo(
    () => columns.filter((c) => c.board_id === board.id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [columns, board.id],
  );
  const boardLabels = useMemo(
    () => (labels || []).filter((l) => l.board_id === board.id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [labels, board.id],
  );
  const boardArchive = useMemo(
    () => archived.filter((c) => c.board_id === board.id),
    [archived, board.id],
  );
  // Only the labels that still exist can be filtered by.
  const activeFilter = useMemo(
    () => filterIds.filter((id) => boardLabels.some((l) => l.id === id)),
    [filterIds, boardLabels],
  );

  const boardCards = useMemo(
    () => cards.filter((c) => c.board_id === board.id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [cards, board.id],
  );
  const cardsByColumn = useMemo(() => groupByColumn(boardCards), [boardCards]);
  const dateOn = !!dateFilter;
  // Every card, or only the ones wearing one of the labels the filter is set to.
  const visibleCards = useMemo(() => (
    activeFilter.length === 0
      ? boardCards
      : boardCards.filter((c) => (c.label_ids || []).some((id) => activeFilter.includes(id)))
  ), [activeFilter, boardCards]);

  /**
   * The order of a day: the places it was put in by hand first, and after them
   * whatever has not been placed yet, in the order it stands on the board.
   */
  const byDay = useMemo(() => {
    const rank = new Map(boardColumns.map((c, i) => [c.id, i]));
    const placed = (c) => c.due_position ?? Number.MAX_SAFE_INTEGER;
    return (a, b) => placed(a) - placed(b)
      || (rank.get(a.column_id) ?? 0) - (rank.get(b.column_id) ?? 0)
      || (a.position ?? 0) - (b.position ?? 0);
  }, [boardColumns]);

  // Every card of a day, filters aside: a card dropped into a day has to find
  // its place among all of them, not only among the ones on screen.
  const fullByDay = useMemo(() => {
    const map = new Map();
    boardCards.forEach((c) => {
      if (!c.due_date) return;
      const bucket = map.get(c.due_date);
      if (bucket) bucket.push(c);
      else map.set(c.due_date, [c]);
    });
    map.forEach((list) => list.sort(byDay));
    return map;
  }, [boardCards, byDay]);

  /**
   * The day columns standing to the left of the board: everything overdue,
   * then one column per day that has cards or reminders, up to as far as the
   * filter looks. A day with neither is not worth a column of its own.
   */
  const dateColumns = useMemo(() => {
    if (!dateFilter) return [];
    const today = dueInDays(0);
    const last = dateFilterLimit(dateFilter);
    const bucketBy = (field) => {
      const map = new Map();
      visibleCards
        .filter((c) => c[field] && (!last || c[field] <= last))
        .forEach((c) => {
          const key = c[field] < today ? OVERDUE_KEY : c[field];
          const bucket = map.get(key);
          if (bucket) bucket.push(c);
          else map.set(key, [c]);
        });
      return map;
    };
    const groups = bucketBy('due_date');
    const reminders = bucketBy('remind_date');
    // Those set for a time on top, then those for the whole day; within each
    // the starred first, then the earliest.
    const byReminder = (a, b) => Number(!!shortTime(b.remind_time)) - Number(!!shortTime(a.remind_time))
      || Number(!!b.remind_starred) - Number(!!a.remind_starred)
      || a.remind_date.localeCompare(b.remind_date)
      || shortTime(a.remind_time).localeCompare(shortTime(b.remind_time))
      || (a.title || '').localeCompare(b.title || '');

    const out = [];
    if (groups.has(OVERDUE_KEY) || reminders.has(OVERDUE_KEY)) {
      out.push({
        key: OVERDUE_KEY,
        title: 'Просроченные',
        accent: OVERDUE_ACCENT,
        // A column of several days at once has one sensible order: the oldest
        // debt at the top.
        cards: (groups.get(OVERDUE_KEY) || []).sort((a, b) => a.due_date.localeCompare(b.due_date) || byDay(a, b)),
        reminders: (reminders.get(OVERDUE_KEY) || []).sort(byReminder),
      });
    }
    Array.from(new Set([...groups.keys(), ...reminders.keys()]))
      .filter((k) => k !== OVERDUE_KEY)
      .sort()
      .forEach((day) => out.push({
        key: day,
        title: dateColumnTitle(day),
        accent: day === today ? TODAY_ACCENT : DAY_ACCENT,
        cards: (groups.get(day) || []).sort(byDay),
        reminders: (reminders.get(day) || []).sort(byReminder),
      }));
    return out;
  }, [dateFilter, visibleCards, byDay]);

  // A card with a date belongs to its day, not to a stage of work: it is only
  // ever seen in its date column (and only while the board is laid out by
  // date). The stage columns hold what has not been planned yet, whichever way
  // the board is shown — so a plan can never be lost by dropping the column a
  // card once happened to sit in.
  const shownByColumn = useMemo(
    () => groupByColumn(visibleCards.filter((c) => !c.due_date)),
    [visibleCards],
  );

  // Below this width the columns can be laid out one under another, if the
  // board is set to; a wide window always shows them side by side.
  const narrow = useMediaQuery('(max-width: 640px)');
  const stacked = narrow && !!board.kanban_mobile_single;
  const atStart = newCardPosition(board) === 'start';

  const cardSettings = {
    showDescription: board.kanban_show_description !== false,
    // A client is not a checklist: on a CRM board the tasks of a card stay out of sight.
    showTasks: !crm && board.kanban_show_tasks !== false,
    showSubtasks: !crm && !!board.kanban_show_subtasks,
    quickAdd: board.kanban_quick_add !== false,
    hideDue: dateOn,
    atStart,
    stacked,
    crm,
  };

  const today = dueInDays(0);
  const doneToday = useMemo(
    () => (crm ? clientsOn(touches, today) : 0),
    [crm, touches, today],
  );
  const openDone = (anchorEl, card) => setDoneFor({ cardId: card.id, anchor: { current: anchorEl } });
  // Everything past due, cards and reminders alike, is put on today; a reminder keeps its time.
  const moveOverdueToToday = (group) => {
    group.reminders.forEach((c) => updateCard(c.id, { remind_date: today }));
    group.cards.forEach((c) => updateCard(c.id, { due_date: today }));
  };
  const doneCard = doneFor ? cards.find((c) => c.id === doneFor.cardId && c.remind_date) : null;
  const width = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, board.kanban_column_width ?? 280));

  const activeCard = activeId ? cards.find((c) => c.id === activeId) : null;

  // Shift and the wheel walk the columns sideways; the plain wheel is left to
  // the cards of a column.
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!e.shiftKey || e.deltaY === 0) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const canPanFrom = (target) => (
    target === boardRef.current || target?.classList?.contains('kanban__pan-space')
  );

  const startPan = (e) => {
    if (stacked || e.button !== 0 || !canPanFrom(e.target)) return;
    const el = boardRef.current;
    if (!el) return;
    pan.current = { pointerId: e.pointerId, x: e.clientX, left: el.scrollLeft, moved: false };
    el.setPointerCapture?.(e.pointerId);
  };

  const movePan = (e) => {
    const p = pan.current;
    const el = boardRef.current;
    if (!p || !el) return;
    const dx = e.clientX - p.x;
    if (!p.moved) {
      if (Math.abs(dx) < 4) return;
      p.moved = true;
      el.classList.add('kanban__board--panning');
    }
    el.scrollLeft = p.left - dx;
  };

  const endPan = () => {
    const p = pan.current;
    const el = boardRef.current;
    if (!p || !el) return;
    el.releasePointerCapture?.(p.pointerId);
    el.classList.remove('kanban__board--panning');
    pan.current = null;
  };

  /**
   * Where a card lands in the full list of a column, given the gap it was
   * dropped into among the cards that are on screen. The two differ as soon as
   * the board is filtered.
   */
  const dropIndex = (columnId, shownIndex, movedId) => {
    const full = (cardsByColumn.get(columnId) || []).filter((c) => c.id !== movedId);
    const shown = (shownByColumn.get(columnId) || []).filter((c) => c.id !== movedId);
    const anchor = shown[shownIndex];
    if (!anchor) return full.length;
    const at = full.findIndex((c) => c.id === anchor.id);
    return at < 0 ? full.length : at;
  };

  /**
   * A card landing in a column of the board itself. While the board is laid
   * out by date, those columns are the unplanned half of it, so a card dragged
   * back into one gives up its date instead of jumping to a day column.
   */
  const landInColumn = (moved, columnId, index) => {
    moveCard(moved.id, columnId, index);
    if (dateOn && moved.due_date) updateCard(moved.id, { due_date: null });
  };

  const handleDragEnd = ({ active, over }) => {
    setActiveId(null);
    if (!over) return;

    // Columns are reordered among themselves.
    if (boardColumns.some((c) => c.id === active.id)) {
      const overColumnId = boardColumns.some((c) => c.id === over.id)
        ? over.id
        : (parseKanbanSlotId(over.id)?.columnId
          ?? cards.find((c) => c.id === over.id)?.column_id);
      // A day column is no place for a column of the board.
      if (!overColumnId || overColumnId === active.id) return;
      if (!boardColumns.some((c) => c.id === overColumnId)) return;
      const ids = boardColumns.map((c) => c.id);
      reorderColumns(arrayMove(ids, ids.indexOf(active.id), ids.indexOf(overColumnId)));
      return;
    }

    const moved = cards.find((c) => c.id === active.id);
    if (!moved) return;

    const slot = parseKanbanSlotId(over.id);
    const overCard = slot ? null : cards.find((c) => c.id === over.id);
    if (overCard?.id === moved.id) return;

    // Anywhere among the day columns — a gap, the column, or a card standing
    // in one — the card takes that day and the place it was dropped at, while
    // the column it belongs to on the board stays as it is.
    const day = dateColumnKey(slot ? slot.columnId : over.id)
      ?? (dateOn && overCard?.due_date ? overCard.due_date : null);
    if (day) {
      if (day === OVERDUE_KEY || isOverdue(day)) return;
      // A client handed to a day is to be got back to that day: the card stays
      // in its stage of the funnel and the day gets its reminder.
      if (crm && !moved.due_date) {
        if (moved.remind_date !== day) updateCard(moved.id, { remind_date: day });
        return;
      }
      const shown = (dateColumns.find((g) => g.key === day)?.cards || []);
      const before = fullByDay.get(day) || [];
      const rest = before.filter((c) => c.id !== moved.id);
      let at = rest.length;
      if (slot) {
        // The gaps are numbered over the cards as they are drawn, which is
        // both fewer than all of them and one too many while the dragged card
        // is still among them.
        const above = shown.slice(0, slot.index).filter((c) => c.id !== moved.id).length;
        const anchor = shown.filter((c) => c.id !== moved.id)[above];
        const found = anchor ? rest.findIndex((c) => c.id === anchor.id) : -1;
        at = found < 0 ? rest.length : found;
      } else if (overCard) {
        const translated = active.rect.current.translated;
        const middle = over.rect.top + over.rect.height / 2;
        const pointerY = translated ? translated.top + translated.height / 2 : middle;
        const found = rest.findIndex((c) => c.id === overCard.id);
        if (found >= 0) at = found + (pointerY > middle ? 1 : 0);
      }
      const ordered = rest.map((c) => c.id);
      ordered.splice(Math.max(0, Math.min(at, ordered.length)), 0, moved.id);
      const unchanged = moved.due_date === day
        && before.length === ordered.length
        && before.every((c, i) => c.id === ordered[i]);
      if (!unchanged) planDay(day, ordered, moved.id);
      return;
    }

    if (slot) {
      // The slot index counts the cards as they are drawn, so the dragged card
      // itself has to be discounted when it comes from above the gap.
      const shownAt = (shownByColumn.get(slot.columnId) || [])
        .slice(0, slot.index)
        .filter((c) => c.id !== moved.id).length;
      landInColumn(moved, slot.columnId, dropIndex(slot.columnId, shownAt, moved.id));
      return;
    }

    // Dropped on a column itself (its head, or a folded one): join the end.
    if (boardColumns.some((c) => c.id === over.id)) {
      const list = (cardsByColumn.get(over.id) || []).filter((c) => c.id !== moved.id);
      landInColumn(moved, over.id, list.length);
      return;
    }

    if (!overCard) return;
    const list = (cardsByColumn.get(overCard.column_id) || []).filter((c) => c.id !== moved.id);
    const at = list.findIndex((c) => c.id === overCard.id);
    const translated = active.rect.current.translated;
    const overMiddleY = over.rect.top + over.rect.height / 2;
    const pointerY = translated ? translated.top + translated.height / 2 : overMiddleY;
    landInColumn(moved, overCard.column_id, at + (pointerY > overMiddleY ? 1 : 0));
  };

  return (
    <section className="kanban">
      <div className="kanban__header">
        <span className="kanban__title">{board.title}</span>
        <span className="kanban__header-gap" />
        {crm && (
          <button
            type="button"
            ref={statsBtnRef}
            className={`kanban__done-count ${statsOpen ? 'kanban__done-count--open' : ''}`}
            onClick={() => setStatsOpen((v) => !v)}
            aria-label={`Клиентов в работе сегодня: ${doneToday}`}
            title="Клиентов в работе сегодня: выполнена задача или было касание"
          >
            <CheckGlyph />
            <span>{doneToday}</span>
          </button>
        )}
        <button
          type="button"
          ref={dateBtnRef}
          className="kanban__icon-btn"
          onMouseEnter={() => hasHover && setDateHover(true)}
          onMouseLeave={() => hasHover && setDateHover(false)}
          onClick={() => setDateOpen((v) => !v)}
          aria-label="Фильтровать по датам"
          title="Фильтровать по датам"
        >
          <img src={hasHover && dateHover ? calNavIcon : calIcon} alt="" />
        </button>
        <button
          type="button"
          ref={filterBtnRef}
          className="kanban__icon-btn"
          onMouseEnter={() => hasHover && setFilterHover(true)}
          onMouseLeave={() => hasHover && setFilterHover(false)}
          onClick={() => setFilterOpen((v) => !v)}
          aria-label="Фильтр по меткам"
          title="Фильтр по меткам"
        >
          <img src={(hasHover && filterHover) || activeFilter.length > 0 ? tagNavIcon : tagIcon} alt="" />
          {activeFilter.length > 0 && <span className="kanban__icon-badge">{activeFilter.length}</span>}
        </button>
        <button
          type="button"
          className="kanban__icon-btn"
          onMouseEnter={() => hasHover && setPlusHover(true)}
          onMouseLeave={() => hasHover && setPlusHover(false)}
          onClick={() => addColumn(board.id)}
          aria-label="Добавить столбец"
          title="Добавить столбец"
        >
          <img src={hasHover && plusHover ? plusNavIcon : plusIcon} alt="" />
        </button>
        <button
          type="button"
          className="kanban__icon-btn"
          onMouseEnter={() => hasHover && setSettingsHover(true)}
          onMouseLeave={() => hasHover && setSettingsHover(false)}
          onClick={() => setSettingsOpen(true)}
          aria-label="Настройки доски"
          title="Настройки доски"
        >
          <img src={hasHover && settingsHover ? settingsNavIcon : settingsIcon} alt="" />
        </button>
        <button
          type="button"
          className="kanban__icon-btn"
          onMouseEnter={() => hasHover && setArchiveHover(true)}
          onMouseLeave={() => hasHover && setArchiveHover(false)}
          onClick={() => setArchiveOpen(true)}
          aria-label="Архив плашек"
          title="Архив плашек"
        >
          <img src={hasHover && archiveHover ? archiveNavIcon : archiveIcon} alt="" />
        </button>
        {statsOpen && (
          <Popover anchor={statsBtnRef} onClose={() => setStatsOpen(false)} className="crm-stats-pop">
            <CrmStats
              touches={touches}
              cards={boardCards}
              archived={boardArchive}
              onOpenCard={(id) => {
                setStatsOpen(false);
                onOpenCard(id);
              }}
            />
          </Popover>
        )}
        {dateOpen && (
          <Popover anchor={dateBtnRef} onClose={() => setDateOpen(false)} className="kanban-filter">
            <div className="kanban-filter__head">Фильтровать по датам</div>
            {DATE_FILTERS.map((f) => {
              const on = dateFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`kanban-filter__item ${on ? 'kanban-filter__item--on' : ''}`}
                  onClick={() => pickDateFilter(f.id)}
                >
                  <span className="kanban-filter__title">{f.title}</span>
                  {on && <span className="kanban-menu__check" aria-hidden>✓</span>}
                </button>
              );
            })}
            {dateOn && (
              <button
                type="button"
                className="kanban-filter__reset"
                onClick={() => pickDateFilter(null)}
              >
                Выключить
              </button>
            )}
          </Popover>
        )}
        {filterOpen && (
          <Popover anchor={filterBtnRef} onClose={() => setFilterOpen(false)} className="kanban-filter">
            <div className="kanban-filter__head">Показывать плашки с метками</div>
            {boardLabels.length === 0 && (
              <div className="kanban-filter__empty">Меток пока нет. Их можно завести в любой плашке.</div>
            )}
            {boardLabels.map((l) => {
              const on = activeFilter.includes(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  className={`kanban-filter__item ${on ? 'kanban-filter__item--on' : ''}`}
                  onClick={() => setFilterIds((prev) => (
                    prev.includes(l.id) ? prev.filter((x) => x !== l.id) : [...prev, l.id]
                  ))}
                >
                  <span className="kanban-menu__dot" style={{ background: l.color }} aria-hidden />
                  <span className="kanban-filter__title">{l.title || 'Метка'}</span>
                  {on && <span className="kanban-menu__check" aria-hidden>✓</span>}
                </button>
              );
            })}
            {activeFilter.length > 0 && (
              <button type="button" className="kanban-filter__reset" onClick={() => setFilterIds([])}>
                Показать все
              </button>
            )}
          </Popover>
        )}
      </div>
      <div className="kanban__header-line" />

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={({ active }) => setActiveId(active.id)}
        onDragCancel={() => setActiveId(null)}
        onDragEnd={handleDragEnd}
      >
        <div
          className={`kanban__board ${stacked ? 'kanban__board--stack' : ''}`}
          ref={boardRef}
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
        >
          {dateColumns.map((group) => (
            <DateColumn
              key={group.key}
              group={group}
              width={width}
              settings={cardSettings}
              tasks={tasks}
              getSubtasks={getSubtasks}
              boardLabels={boardLabels}
              onToggleTask={onToggleTask}
              onOpenCard={onOpenCard}
              // A card planned for a day still has to live somewhere on the
              // board, and the first column is where work starts. On a CRM
              // board too it is a card of that day, shown in its column.
              onAddCard={boardColumns.length > 0
                ? (day, title) => addCard(board.id, boardColumns[0].id, { title, due_date: day, atStart })
                : null}
              onCardMenu={(e, card) => setCardMenu({ x: e.clientX, y: e.clientY, card })}
              onToggleFold={(cardId, collapsed) => updateCard(cardId, { collapsed })}
              onClearReminder={(cardId) => updateCard(cardId, { remind_date: null, remind_time: null })}
              onStarReminder={(card) => updateCard(card.id, { remind_starred: !card.remind_starred })}
              onMoveReminder={(cardId, date) => updateCard(cardId, { remind_date: date })}
              onDoneReminder={openDone}
              hasHover={hasHover}
              editingCardId={editingCardId}
              onTitleCommit={(cardId, title) => updateCard(cardId, { title })}
              onEditDone={() => setEditingCardId(null)}
              onMoveToToday={crm && group.key === OVERDUE_KEY ? moveOverdueToToday : undefined}
            />
          ))}
          {dateColumns.length > 0 && <div className="kanban__split" aria-hidden />}

          {/* Columns differ in width once some of them are folded, so the plain
              rect strategy previews the shuffling better than the list one. */}
          <SortableContext items={boardColumns.map((c) => c.id)} strategy={rectSortingStrategy}>
            {boardColumns.map((column) => (
              <KanbanColumn
                key={column.id}
                column={column}
                cards={shownByColumn.get(column.id) || []}
                width={width}
                settings={cardSettings}
                tasks={tasks}
                getSubtasks={getSubtasks}
                boardLabels={boardLabels}
                onToggleTask={onToggleTask}
                onOpenCard={onOpenCard}
                onAddCard={(columnId, title) => addCard(board.id, columnId, { title, atStart })}
                onUpdateColumn={updateColumn}
                onDeleteColumn={deleteColumn}
                onCardMenu={(e, card) => setCardMenu({ x: e.clientX, y: e.clientY, card })}
                onToggleFold={(cardId, collapsed) => updateCard(cardId, { collapsed })}
                hasHover={hasHover}
                editingCardId={editingCardId}
                onTitleCommit={(cardId, title) => updateCard(cardId, { title })}
                onEditDone={() => setEditingCardId(null)}
                onDoneReminder={openDone}
              />
            ))}
          </SortableContext>
          {/* Free space to take hold of the board by, past the last column.
              Stacked, there is nothing to pan to. */}
          {!stacked && <div className="kanban__pan-space" />}
        </div>

        <DragOverlay dropAnimation={{ duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
          {activeCard ? (
            <KanbanCard
              card={activeCard}
              settings={cardSettings}
              tasks={tasks}
              getSubtasks={getSubtasks}
              boardLabels={boardLabels}
              overlay
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      {cardMenu && (
        <CardContextMenu
          key={cardMenu.card.id}
          card={cards.find((c) => c.id === cardMenu.card.id) || cardMenu.card}
          at={cardMenu}
          columns={boardColumns}
          cardsByColumn={cardsByColumn}
          boardLabels={boardLabels}
          onUpdate={updateCard}
          onDuplicate={duplicateCard}
          onDelete={deleteCard}
          onMove={(cardId, columnId, index) => {
            // Sent to a stage of work, a dated card gives up its date so it
            // actually lands there instead of staying in its day column.
            const c = cards.find((x) => x.id === cardId);
            moveCard(cardId, columnId, index);
            if (c?.due_date) updateCard(cardId, { due_date: null });
          }}
          onMoveToBoard={moveCardToBoard}
          boardTargets={boardTargets}
          crm={crm}
          onOpen={onOpenCard}
          onQuickEdit={setEditingCardId}
          onComplete={onCompleteReminder}
          onClose={() => setCardMenu(null)}
        />
      )}

      {doneCard && (
        <Popover anchor={doneFor.anchor} align="left" onClose={() => setDoneFor(null)} className="kanban-remind-pop">
          <CrmDoneForm
            key={doneCard.id}
            onSubmit={(result) => {
              onCompleteReminder?.(doneCard, result);
              setDoneFor(null);
            }}
          />
        </Popover>
      )}

      {crm && board.kanban_crm_day_plan > 0 && (
        <CrmDayPlan
          key={board.id}
          plan={board.kanban_crm_day_plan}
          touches={touches}
          loaded={touchesLoaded}
          raised={cardOpen}
          onOpen={() => setStatsOpen(true)}
        />
      )}

      {settingsOpen && (
        <BoardSettingsModal
          board={board}
          onChange={(patch) => {
            onUpdateBoard(board.id, patch);
            // The day columns are where a CRM is worked from, so turning it on
            // lays the board out by date unless it already is.
            if (patch.kanban_crm && !dateFilter) onDateFilterChange?.(board.id, 'days7');
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {archiveOpen && (
        <ArchiveModal
          cards={boardArchive}
          columns={boardColumns}
          canRestore={boardColumns.length > 0}
          onRestore={restoreCard}
          onPurge={purgeCard}
          onPurgeAll={() => purgeArchive(board.id)}
          onClose={() => setArchiveOpen(false)}
        />
      )}
    </section>
  );
}
