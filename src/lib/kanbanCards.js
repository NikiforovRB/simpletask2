import { MONTH_GENITIVE_RU, WEEKDAY_SHORT_RU, toLocalDateString } from '../constants';

/** The strip of a column that was never given a colour of its own. */
export const DEFAULT_COLUMN_COLOR = '#5a86ee';

/** "20 августа, чт", with the year added once it is not the current one. */
export function formatDueDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTH_GENITIVE_RU[d.getMonth()]}${year}, ${WEEKDAY_SHORT_RU[d.getDay()]}`;
}

/** The same, for a timestamp rather than a plain date. */
export function formatStamp(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : formatDueDate(toLocalDateString(d));
}

/** "осталось 28 дней" — how long an archived card is still kept. */
export function archiveDaysLeft(deletedAt, days) {
  const spent = Math.floor((Date.now() - Date.parse(deletedAt)) / 86400000);
  const left = Math.max(0, days - spent);
  const teen = left % 100 >= 11 && left % 100 <= 14;
  const last = left % 10;
  let word = 'дней';
  if (!teen && last === 1) word = 'день';
  else if (!teen && last >= 2 && last <= 4) word = 'дня';
  return `осталось ${left} ${word}`;
}

/** True once the due day has passed; the card is highlighted from then on. */
export function isOverdue(dateStr) {
  return !!dateStr && dateStr < toLocalDateString(new Date());
}

/** "HH:MM" of a Postgres time ("18:00:00"), or '' when there is none. */
export function shortTime(time) {
  const m = /^(\d{1,2}):(\d{2})/.exec(time || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

/** "27 октября, вт • 18:00", or the day alone when no time is set. */
export function formatReminder(date, time) {
  const at = shortTime(time);
  return at ? `${formatDueDate(date)} • ${at}` : formatDueDate(date);
}

/** The same, with yesterday, today and tomorrow named rather than dated: "Сегодня • 19:00". */
export function formatReminderNear(date, time) {
  const near = { [dueInDays(-1)]: 'Вчера', [dueInDays(0)]: 'Сегодня', [dueInDays(1)]: 'Завтра' };
  const day = near[date] ?? formatDueDate(date);
  const at = shortTime(time);
  return at ? `${day} • ${at}` : day;
}

/** The times a reminder is most often set for, offered as chips. */
export const REMIND_TIMES = ['09:00', '12:00', '15:00', '18:00', '21:00'];

/** "27 окт." — a picked day among the chips. */
export const shortDate = (dateStr) => new Date(`${dateStr}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

/** 'overdue' once the day has passed, 'today', or 'future' — the colour of a reminder. */
export function reminderState(date) {
  const today = toLocalDateString(new Date());
  if (date < today) return 'overdue';
  return date === today ? 'today' : 'future';
}

/** Today plus `days`, as YYYY-MM-DD. */
export function dueInDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
}

/** Black or white, whichever stays readable on a label of that colour. */
export function labelTextColor(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const luma = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return luma > 150 ? '#1a1a1a' : '#ffffff';
}

/** The same colour, thinned out. */
export function withAlpha(hex, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * The fill of a card: a fifth of the chosen colour laid over the surface a
 * card usually has, so that it reads as tinted and its text stays legible in
 * either theme.
 */
export function cardFill(hex) {
  return /^#([0-9a-f]{6})$/i.test(hex || '') ? `color-mix(in srgb, ${hex} 20%, var(--bg-elev))` : null;
}

/*
 * «Деньги»: a task line opens with its amount — "249 • MMB", "1 500 Прана",
 * "249 + 249 — Агрозаказ", "300₽: Алмикс". The number has to stand apart from
 * the word after it, so "3D модель" is not read as three roubles.
 */
const NUM = String.raw`\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?`;
const MONEY_LEAD = new RegExp(
  String.raw`^\s*((?:${NUM})(?:\s*\+\s*(?:${NUM}))*)(?:\s*(?:₽|руб\.?|р\.))?(?=$|[\s•·:|—–-])\s*(?:[•·:|—–-]\s*)?`,
  'i',
);

/** The amount a task line opens with, or null, and the words after it. */
export function moneyLine(title) {
  const text = title || '';
  const m = MONEY_LEAD.exec(text);
  if (!m) return { amount: null, label: text };
  const amount = m[1]
    .split('+')
    .reduce((sum, part) => sum + Number(part.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')), 0);
  return { amount: Math.round(amount * 100) / 100, label: text.slice(m[0].length).trim() };
}

/**
 * What a task is worth: its own amount, or else what its open subtasks add up
 * to, so a group line ("Клиенты") counts once — through its children — and a
 * line with a sum of its own is not counted twice. Null when nothing has one.
 */
export function taskMoney(task, subtasks) {
  const own = moneyLine(task.title).amount;
  if (own !== null) return own;
  let sum = null;
  for (const st of subtasks(task.id)) {
    if (st.completed_at) continue;
    const a = taskMoney(st, subtasks);
    if (a !== null) sum = (sum ?? 0) + a;
  }
  return sum;
}

/** The total of a card: its open lines, each worth what taskMoney says. */
export function moneyTotal(list, subtasks) {
  const sum = list.reduce((acc, t) => (t.completed_at ? acc : acc + (taskMoney(t, subtasks) ?? 0)), 0);
  return Math.round(sum * 100) / 100;
}

const moneyFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

/** "1 500 ₽", with spaces that never break the number apart. */
export function formatMoney(n) {
  return `${moneyFormat.format(n)}\u00a0₽`;
}

/** The amount typed into a field — "15 000", "1500,50 ₽" — or null when there is none. */
export function parseAmount(text) {
  const clean = String(text ?? '').replace(/[\s\u00a0\u202f₽]|руб\.?|р\./gi, '').replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** An amount as it stands in a field: grouped by thousands, no currency sign. */
export function amountText(n) {
  return n === null || n === undefined || n === '' ? '' : moneyFormat.format(Number(n));
}

/** The labels of a board that a card actually wears, in board order. */
export function cardLabels(card, boardLabels) {
  const ids = card?.label_ids || [];
  if (ids.length === 0) return [];
  return boardLabels.filter((l) => ids.includes(l.id));
}

/**
 * How far ahead the board looks when it is laid out by date. Whatever is
 * chosen, everything already late is always shown: a missed day is the one
 * thing that must not fall out of sight.
 */
export const DATE_FILTERS = [
  { id: 'today', title: 'Только сегодня', ahead: 0 },
  { id: 'tomorrow', title: 'Сегодня и завтра', ahead: 1 },
  { id: 'days3', title: 'Ближайшие 3 дня', ahead: 2 },
  { id: 'days7', title: 'Ближайшие 7 дней', ahead: 6 },
  { id: 'all', title: 'Все', ahead: null },
];

/** The last day a filter reaches, or null when it reaches everything. */
export function dateFilterLimit(id) {
  const found = DATE_FILTERS.find((f) => f.id === id);
  return found && found.ahead !== null ? dueInDays(found.ahead) : null;
}

export const OVERDUE_KEY = 'overdue';
export const OVERDUE_ACCENT = '#f33737';
export const TODAY_ACCENT = '#5a86ee';
export const DAY_ACCENT = '#666666';

/** The id a date column is dropped on: `kdate::overdue` or `kdate::2026-08-20`. */
export const dateColumnId = (key) => `kdate::${key}`;

/** The day behind such an id, `overdue`, or null for anything else. */
export function dateColumnKey(id) {
  return typeof id === 'string' && id.startsWith('kdate::') ? id.slice(7) : null;
}

/** "Сегодня, 20 августа, чт" — the heading of one day column. */
export function dateColumnTitle(dateStr) {
  if (dateStr === dueInDays(0)) return `Сегодня, ${formatDueDate(dateStr)}`;
  if (dateStr === dueInDays(1)) return `Завтра, ${formatDueDate(dateStr)}`;
  return formatDueDate(dateStr);
}
