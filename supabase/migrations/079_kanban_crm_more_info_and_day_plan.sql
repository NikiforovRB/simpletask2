-- More about a CRM client, behind «Показать больше информации» on its card:
-- the company, its address, its line of business and an email.
-- And the touches a CRM board means to make a day: with a plan set, the board
-- shows it against the day's fact; null is no plan, and nothing is shown.

alter table public.kanban_cards
  add column if not exists company text not null default '',
  add column if not exists address text not null default '',
  add column if not exists rubric text not null default '',
  add column if not exists email text not null default '';

alter table public.task_projects
  add column if not exists kanban_crm_day_plan integer
    check (kanban_crm_day_plan is null or kanban_crm_day_plan between 1 and 1000);
