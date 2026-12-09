-- A comment on the reminder of a card, shown under it in the list of its day,
-- and the colour it is written in: one of the colours of the cards; null is
-- the usual grey.

alter table public.kanban_cards
  add column if not exists remind_note text not null default '',
  add column if not exists remind_note_color text;
