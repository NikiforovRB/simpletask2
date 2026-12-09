-- The place of a pinned (starred) reminder among the pinned ones of its day,
-- set by dragging them; null keeps it after those placed by hand.
-- And whether the reminders of a CRM board show the button of the messenger.

alter table public.kanban_cards
  add column if not exists remind_pin_position double precision;

alter table public.task_projects
  add column if not exists kanban_remind_contact boolean not null default true;
