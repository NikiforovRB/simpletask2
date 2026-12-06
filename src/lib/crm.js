import { toLocalDateString } from '../constants';
import { dueInDays, formatDueDate } from './kanbanCards';

/** The messengers a client can be reached in, in the order they are offered. */
export const MESSENGERS = [
  { id: 'telegram', label: 'Telegram' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'max', label: 'Max' },
];

export const messengerLabel = (id) => MESSENGERS.find((m) => m.id === id)?.label ?? '';

/**
 * What a touch can have been beyond a message, with the words its count is
 * read in: 1 видеозвонок, 2 видеозвонка, 5 видеозвонков.
 */
export const MEETINGS = [
  { id: 'video', label: 'Видеозвонок', forms: ['видеозвонок', 'видеозвонка', 'видеозвонков'] },
  { id: 'live', label: 'Живая встреча', forms: ['живая встреча', 'живые встречи', 'живых встреч'] },
];

export const meetingLabel = (id) => MEETINGS.find((m) => m.id === id)?.label ?? '';

/** "3 видеозвонка". */
export function meetingCount(meeting, n) {
  const [one, few, many] = meeting.forms;
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

/** How many of the touches were of each kind: { video: n, live: n }. */
export function meetingsOf(touches) {
  const out = Object.fromEntries(MEETINGS.map((m) => [m.id, 0]));
  for (const t of touches) if (t.meeting in out) out[t.meeting] += 1;
  return out;
}

const dialable = (phone) => {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = `7${d.slice(1)}`;
  else if (d.length === 10 && d.startsWith('9')) d = `7${d}`;
  return d.length >= 6 ? d : '';
};

/**
 * The digits of a phone the way the world dials it: a Russian number typed
 * as 8 999… or 999… becomes 7 999…. Of several numbers, separated by commas,
 * the first. Empty while there is too little to dial.
 */
export function phoneDigits(phone) {
  return dialable(String(phone || '').split(/[,;]/)[0]);
}

/** Every number of a phone field, each the way phoneDigits gives it. */
export function allPhoneDigits(phone) {
  return String(phone || '').split(/[,;]/).map(dialable).filter(Boolean);
}

/**
 * A Telegram username however it was pasted — "@name", "t.me/name", a full
 * link — down to the name itself. Empty when it is not one.
 */
export function telegramHandle(value) {
  const s = String(value || '').trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '');
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(s) ? s : '';
}

/**
 * A link to a profile in Max however it was pasted — with or without https,
 * from the app or from its web version — as a full address. Empty when it is
 * not one. Max hands these out from «Контакты» → «+» → «Пригласить по ссылке».
 */
export function maxLink(value) {
  const m = String(value || '').trim().match(/^(?:https?:\/\/)?((?:www\.|web\.)?max\.ru\/\S+)$/i);
  return m ? `https://${m[1]}` : '';
}

/**
 * Where a press on the contact of a client leads: the chat in its messenger,
 * or a call when no messenger is set. In Telegram the username, when there is
 * one, opens that very account; the number is the fallback. Max has no link
 * that opens a chat by number: its profile link does, and without one the
 * number is copied and its web version opened, to be pasted into the search
 * there. Null when there is nothing to reach the client by.
 */
export function contactAction(card) {
  const handle = card?.messenger === 'telegram' ? telegramHandle(card.telegram) : '';
  if (handle) return { kind: 'telegram', url: `https://t.me/${handle}`, title: `Написать @${handle} в Telegram` };
  const profile = card?.messenger === 'max' ? maxLink(card.max_link) : '';
  if (profile) return { kind: 'max', url: profile, title: 'Написать в Max' };
  const d = phoneDigits(card?.phone);
  if (!d) return null;
  switch (card.messenger) {
    case 'telegram':
      return { kind: 'telegram', url: `https://t.me/+${d}`, title: 'Написать в Telegram' };
    case 'whatsapp':
      return { kind: 'whatsapp', url: `https://wa.me/${d}`, title: 'Написать в WhatsApp' };
    case 'max':
      return { kind: 'max', url: 'https://web.max.ru/', copy: `+${d}`, title: 'Скопировать номер и открыть Max' };
    default:
      return { kind: 'phone', url: `tel:+${d}`, title: 'Позвонить' };
  }
}

const fold = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');

/** What the client search looks through, worked out once per change of the cards. */
export function clientIndex(cards) {
  return cards.map((card) => ({
    card,
    title: fold(card.title),
    other: fold(`${card.company || ''}\n${card.email || ''}`),
    digits: allPhoneDigits(card.phone).join(' ') || String(card.phone || '').replace(/\D/g, ''),
  }));
}

/**
 * Clients whose name, company or email holds the query, or whose phone does
 * when the query is a number — "8 999", "+7 999", "999-12" all find +7 999 12….
 * Those whose name starts with it come first. Nothing for less than two characters.
 */
export function searchClients(index, query, limit = 30) {
  const q = fold(query).trim();
  if (q.length < 2) return [];
  const isNumber = /^[\d\s+()-]+$/.test(q);
  const qd = isNumber ? q.replace(/\D/g, '') : '';
  const alt = qd.startsWith('8') ? `7${qd.slice(1)}` : '';
  const first = [];
  const rest = [];
  for (const row of index) {
    const at = row.title.indexOf(q);
    const byPhone = qd.length >= 2 && row.digits && (row.digits.includes(qd) || (alt && row.digits.includes(alt)));
    if (at === 0) first.push(row.card);
    else if (at > 0 || byPhone || (!isNumber && row.other.includes(q))) rest.push(row.card);
    if (first.length >= limit) break;
  }
  return first.concat(rest).slice(0, limit);
}

/** A call to the client, whatever messenger they are in. */
export function callHref(card) {
  const d = phoneDigits(card?.phone);
  return d ? `tel:+${d}` : null;
}

/** With a keyboard Enter sends and Shift+Enter starts a line; on a phone Enter is just a new line. */
export const enterSends = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? true;

/** The local day of a touch, as YYYY-MM-DD. */
export const touchDay = (touch) => toLocalDateString(new Date(touch.touched_at));

/** "18:05" — the local time of a timestamp. */
export function clockOf(iso) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "Сегодня", "Вчера", or "27 октября, вт". */
export function dayHeading(day) {
  if (day === dueInDays(0)) return 'Сегодня';
  if (day === dueInDays(-1)) return 'Вчера';
  return formatDueDate(day);
}

/** A day and a time of day, put back together as a moment in local time. */
export function momentOf(day, time) {
  return new Date(`${day}T${time || '12:00'}:00`).toISOString();
}

/**
 * The work of the board day by day: the clients that were got hold of, a
 * reminder ticked off or a touch written, each counted once a day however
 * many touches it took. day → (card id → that day's touches, oldest first).
 */
export function clientsByDay(touches) {
  const map = new Map();
  for (const t of touches) {
    const day = touchDay(t);
    let clients = map.get(day);
    if (!clients) {
      clients = new Map();
      map.set(day, clients);
    }
    const list = clients.get(t.card_id);
    if (list) list.push(t);
    else clients.set(t.card_id, [t]);
  }
  return map;
}

/** How many clients were got hold of on `day`. */
export function clientsOn(touches, day) {
  const ids = new Set();
  for (const t of touches) if (touchDay(t) === day) ids.add(t.card_id);
  return ids.size;
}

/** Monday of the week a day belongs to, and the six days after it. */
export function weekOf(day) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    return toLocalDateString(x);
  });
}

/** The same day `weeks` weeks away. */
export function shiftWeeks(day, weeks) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + weeks * 7);
  return toLocalDateString(d);
}

/** A uuid made here, so a touch can be shown before the database has it. */
export function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
