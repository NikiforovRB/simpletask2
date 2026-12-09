-- ============================================================
-- simple-tasks2 — FULL schema setup (migrations 001..037 combined)
-- Run once in the Supabase SQL Editor of the target project.
-- ============================================================


-- >>>>>>>>>> 001_schema.sql >>>>>>>>>>

-- User settings: days count (1-7)
create table if not exists public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  days_count int not null default 3 check (days_count >= 1 and days_count <= 7),
  unique(user_id)
);

-- Tasks: top-level and subtasks (parent_id null = top-level)
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid references public.tasks(id) on delete cascade,
  title text not null,
  scheduled_date date,
  completed_at timestamptz,
  position int not null default 0,
  text_color text not null default '#e0e0e0'
);

create index tasks_user_date on public.tasks(user_id, scheduled_date);
create index tasks_user_parent on public.tasks(user_id, parent_id);
create index tasks_user_completed on public.tasks(user_id, completed_at);

alter table public.tasks enable row level security;
alter table public.user_settings enable row level security;

create policy "Users can manage own tasks"
  on public.tasks for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can manage own settings"
  on public.user_settings for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- >>>>>>>>>> 002_new_columns.sql >>>>>>>>>>

-- user_settings: where to add new tasks
alter table public.user_settings
  add column if not exists new_tasks_position text not null default 'start' check (new_tasks_position in ('start', 'end'));

-- tasks: subtasks collapsed state, top margin/line style
alter table public.tasks
  add column if not exists subtasks_collapsed boolean not null default false,
  add column if not exists top_style int not null default 0 check (top_style >= 0 and top_style <= 2);


-- >>>>>>>>>> 003_no_date_visible.sql >>>>>>>>>>

alter table public.user_settings
  add column if not exists no_date_list_visible boolean not null default true;


-- >>>>>>>>>> 004_list_collapsed.sql >>>>>>>>>>

-- Store collapsed state for any list: day card, no-date list, completed list per day or no-date
create table if not exists public.user_list_collapsed (
  user_id uuid not null references auth.users(id) on delete cascade,
  list_key text not null,
  collapsed boolean not null default false,
  primary key (user_id, list_key)
);

alter table public.user_list_collapsed enable row level security;

create policy "Users can manage own list collapsed"
  on public.user_list_collapsed for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- >>>>>>>>>> 005_completed_visible.sql >>>>>>>>>>

-- Persist "Show/Hide completed tasks" per user
alter table public.user_settings
  add column if not exists completed_visible boolean not null default true;


-- >>>>>>>>>> 006_projects_and_buckets.sql >>>>>>>>>>

-- Projects and list types for tasks
create table if not exists public.task_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now()
);

alter table public.task_projects enable row level security;

create policy "Users can manage own projects"
  on public.task_projects for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.tasks
  add column if not exists list_type text not null default 'inbox' check (list_type in ('inbox','someday','project')),
  add column if not exists project_id uuid references public.task_projects(id) on delete cascade;



-- >>>>>>>>>> 007_projects_and_tasks_columns.sql >>>>>>>>>>

-- Ensure projects and list_type/project_id exist (idempotent).
-- Run this if tasks for projects do not show or columns are missing.

-- Projects table (same as 006)
create table if not exists public.task_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now()
);

alter table public.task_projects enable row level security;

drop policy if exists "Users can manage own projects" on public.task_projects;
create policy "Users can manage own projects"
  on public.task_projects for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Tasks: add list_type and project_id if missing
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tasks' and column_name = 'list_type'
  ) then
    alter table public.tasks
      add column list_type text not null default 'inbox'
      check (list_type in ('inbox','someday','project'));
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tasks' and column_name = 'project_id'
  ) then
    alter table public.tasks
      add column project_id uuid references public.task_projects(id) on delete cascade;
  end if;
end $$;


-- >>>>>>>>>> 008_project_position.sql >>>>>>>>>>

-- Order of projects in the menu
alter table public.task_projects
  add column if not exists position int not null default 0;


-- >>>>>>>>>> 009_tasks_replica_identity.sql >>>>>>>>>>

-- Realtime DELETE filters need old row columns (e.g. user_id). Default replica identity
-- only sends the primary key, so postgres_changes with filter never matched DELETEs.
alter table public.tasks replica identity full;


-- >>>>>>>>>> 010_sidebar_width.sql >>>>>>>>>>

alter table public.user_settings
  add column if not exists sidebar_width_px int not null default 220
  check (sidebar_width_px >= 100 and sidebar_width_px <= 400);


-- >>>>>>>>>> 011_task_font_settings.sql >>>>>>>>>>

-- Task title font weight and scale (tasks/subtasks only)
alter table public.user_settings
  add column if not exists task_font_weight text not null default 'medium'
  check (task_font_weight in ('light', 'regular', 'medium', 'semibold'));

alter table public.user_settings
  add column if not exists task_font_scale numeric not null default 1;


-- >>>>>>>>>> 012_habits.sql >>>>>>>>>>

-- Habits and daily entries (payload mirrors client: yes_no, num, time)
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  type text not null check (type in ('yes_no', 'not_more', 'not_less', 'not_later')),
  limit_number double precision,
  limit_time text,
  skip_mode text not null default 'none' check (skip_mode in ('none', 'every_other', 'every_third')),
  streak_enabled boolean not null default true,
  anchor_date date not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists habits_user_position on public.habits(user_id, position);

alter table public.habits enable row level security;

drop policy if exists "Users can manage own habits" on public.habits;
create policy "Users can manage own habits"
  on public.habits for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.habit_entries (
  habit_id uuid not null references public.habits(id) on delete cascade,
  entry_date date not null,
  payload jsonb not null default '{}'::jsonb,
  primary key (habit_id, entry_date)
);

create index if not exists habit_entries_habit on public.habit_entries(habit_id);

alter table public.habit_entries enable row level security;

drop policy if exists "Users can manage own habit entries" on public.habit_entries;
create policy "Users can manage own habit entries"
  on public.habit_entries for all
  using (
    exists (
      select 1 from public.habits h
      where h.id = habit_entries.habit_id and h.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.habits h
      where h.id = habit_entries.habit_id and h.user_id = auth.uid()
    )
  );

alter table public.habits replica identity full;
alter table public.habit_entries replica identity full;

-- Включите Realtime для таблиц habits и habit_entries в Supabase: Project → Database → Publications → supabase_realtime


-- >>>>>>>>>> 013_habits_sidebar_width.sql >>>>>>>>>>

alter table public.user_settings
  add column if not exists habits_sidebar_width_px int not null default 220
  check (habits_sidebar_width_px >= 100 and habits_sidebar_width_px <= 400);


-- >>>>>>>>>> 014_habits_simple_types.sql >>>>>>>>>>

-- Расширяем перечень типов привычек: добавляем "Просто время" и "Просто текст"
alter table public.habits
  drop constraint if exists habits_type_check;

alter table public.habits
  add constraint habits_type_check
  check (type in ('yes_no', 'not_more', 'not_less', 'not_later', 'just_time', 'just_text'));


-- >>>>>>>>>> 015_board.sql >>>>>>>>>>

-- Board items (section "Доска")
create table if not exists public.board_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null default '',
  x int not null default 0,
  y int not null default 0,
  width int not null default 200,
  height int not null default 100,
  text_color text not null default '#ffffff',
  has_border boolean not null default false,
  padding int not null default 10,
  z_index int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists board_items_user on public.board_items(user_id);

alter table public.board_items enable row level security;

drop policy if exists "Users can manage own board items" on public.board_items;
create policy "Users can manage own board items"
  on public.board_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.board_items replica identity full;

-- Board preferences in user_settings
alter table public.user_settings
  add column if not exists board_zoom int not null default 100
  check (board_zoom >= 25 and board_zoom <= 200);

alter table public.user_settings
  add column if not exists board_dots boolean not null default false;

-- Включите Realtime для таблицы board_items: Project → Database → Publications → supabase_realtime


-- >>>>>>>>>> 016_board_items_more.sql >>>>>>>>>>

-- Extra settings for board text blocks: text scale and border color
alter table public.board_items
  add column if not exists text_scale real not null default 1
  check (text_scale >= 0.4 and text_scale <= 3);

alter table public.board_items
  add column if not exists border_color text not null default '#2f2f2f';


-- >>>>>>>>>> 017_boards_in_projects.sql >>>>>>>>>>

-- Unify projects and custom boards in a single left-menu list.
-- task_projects now has a "kind" discriminator:
--   'project' = regular list of tasks (default)
--   'board'   = free-form board with its own text blocks
alter table public.task_projects
  add column if not exists kind text not null default 'project'
  check (kind in ('project', 'board'));

-- Scope board items to a specific custom board (or keep NULL for the
-- built-in "Доска" menu item that cannot be deleted).
alter table public.board_items
  add column if not exists board_id uuid
  references public.task_projects(id) on delete cascade;

create index if not exists board_items_board on public.board_items(board_id);


-- >>>>>>>>>> 018_board_items_border_radius.sql >>>>>>>>>>

alter table public.board_items
  add column if not exists border_radius int not null default 0
  check (border_radius >= 0 and border_radius <= 100);


-- >>>>>>>>>> 019_board_items_kind.sql >>>>>>>>>>

-- Board item kinds: text block, vertical line, horizontal line
alter table public.board_items
  add column if not exists kind text not null default 'text'
  check (kind in ('text', 'line_v', 'line_h'));

-- Allow lines to be 1px thick. Drop the previous min-size constraints if they
-- were defined on width/height (this app does not enforce them in SQL, but be
-- safe in case a constraint exists with this name).
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'board_items_width_min'
  ) then
    alter table public.board_items drop constraint board_items_width_min;
  end if;
  if exists (
    select 1 from pg_constraint
    where conname = 'board_items_height_min'
  ) then
    alter table public.board_items drop constraint board_items_height_min;
  end if;
end $$;


-- >>>>>>>>>> 020_board_items_text_font_weight.sql >>>>>>>>>>

alter table public.board_items
  add column if not exists text_font_weight text not null default 'medium'
  check (text_font_weight in ('light', 'regular', 'medium', 'semibold', 'bold'));


-- >>>>>>>>>> 021_habits_just_text_color.sql >>>>>>>>>>

-- Добавляем тип привычек "Просто текст с цветом" (just_text_color)
alter table public.habits
  drop constraint if exists habits_type_check;

alter table public.habits
  add constraint habits_type_check
  check (type in ('yes_no', 'not_more', 'not_less', 'not_later', 'just_time', 'just_text', 'just_text_color'));


-- >>>>>>>>>> 022_goal_plan.sql >>>>>>>>>>

-- Раздел «Планы с целями»:
--   * goal_plan_items — единый список со всеми пунктами разных секций:
--       kind = 'goal'   — Мои цели
--       kind = 'morning'— Утро (каждое утро)
--       kind = 'evening'— Вечер (каждый вечер)
--       kind = 'action' — Задачи для достижения цели (поддерживает подзадачи через parent_id)
--       kind = 'day'    — Задачи конкретного дня (entry_date != null)
--   * goal_plan_day_notes — фиксированный текст в начале и в конце дня.

create table if not exists public.goal_plan_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('goal', 'morning', 'evening', 'action', 'day')),
  parent_id uuid references public.goal_plan_items(id) on delete cascade,
  text text not null default '',
  completed_at timestamptz,
  position int not null default 0,
  entry_date date,
  goal_id uuid references public.goal_plan_items(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists goal_plan_items_user_kind_pos
  on public.goal_plan_items(user_id, kind, position);
create index if not exists goal_plan_items_user_kind_date
  on public.goal_plan_items(user_id, kind, entry_date);
create index if not exists goal_plan_items_user_parent
  on public.goal_plan_items(user_id, parent_id);

alter table public.goal_plan_items enable row level security;

drop policy if exists "Users can manage own goal_plan_items" on public.goal_plan_items;
create policy "Users can manage own goal_plan_items"
  on public.goal_plan_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.goal_plan_day_notes (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  start_text text not null default '',
  end_text text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, entry_date)
);

alter table public.goal_plan_day_notes enable row level security;

drop policy if exists "Users can manage own goal_plan_day_notes" on public.goal_plan_day_notes;
create policy "Users can manage own goal_plan_day_notes"
  on public.goal_plan_day_notes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.goal_plan_items replica identity full;
alter table public.goal_plan_day_notes replica identity full;

-- В Supabase Dashboard включите Realtime для таблиц goal_plan_items и goal_plan_day_notes.


-- >>>>>>>>>> 023_goal_plan_text_color.sql >>>>>>>>>>

-- Per-item text color for goal_plan_items (used for day tasks).
alter table public.goal_plan_items
  add column if not exists text_color text;


-- >>>>>>>>>> 024_goal_plan_day_note_colors.sql >>>>>>>>>>

-- Per-text color for the goal plan day notes (start_text / end_text).
alter table public.goal_plan_day_notes
  add column if not exists start_color text,
  add column if not exists end_color text;


-- >>>>>>>>>> 025_goal_plan_subtasks_collapsed.sql >>>>>>>>>>

-- Per-item collapsed/expanded state for subtask lists in goal_plan_items.
alter table public.goal_plan_items
  add column if not exists subtasks_collapsed boolean not null default false;


-- >>>>>>>>>> 026_user_theme.sql >>>>>>>>>>

-- App-wide theme preference for the current user: 'dark' (default) or 'light'.
alter table public.user_settings
  add column if not exists theme text not null default 'dark'
  check (theme in ('dark', 'light'));


-- >>>>>>>>>> 027_goal_plan_top_gap.sql >>>>>>>>>>

-- Per-item top-gap flag for goal_plan_items.
-- When true, the row gets an extra 40px of breathing room above it inside
-- the day list. Toggleable from the row toolbar; currently only surfaced
-- for top-level day tasks but stored generically.
alter table public.goal_plan_items
  add column if not exists top_gap boolean not null default false;


-- >>>>>>>>>> 028_focus_and_task_time.sql >>>>>>>>>>

-- Feature: task time-of-day + local reminders, and focus/Pomodoro sessions.

-- 1. Time-of-day and reminder offset for tasks. `scheduled_time` is a local
--    wall-clock time (no timezone) paired with the existing `scheduled_date`.
--    `reminder_minutes` is how many minutes BEFORE the time to notify:
--    null = no reminder, 0 = at the exact time, otherwise 5/10/30/60.
alter table public.tasks
  add column if not exists scheduled_time time,
  add column if not exists reminder_minutes int;

-- Same for goal-plan day items (they already carry an entry_date).
alter table public.goal_plan_items
  add column if not exists scheduled_time time,
  add column if not exists reminder_minutes int;

-- 2. Focus / Pomodoro sessions. A session can target a task (from any list or
--    project) or a goal-plan item, or be a free-standing focus block. We store
--    a denormalized title + a string id (no FK, since it may point at either
--    table) so analytics survive the source row being deleted.
create table if not exists public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_ref text,
  task_title text not null default '',
  source text not null default 'custom' check (source in ('task', 'goal_plan', 'custom')),
  mode text not null default 'stopwatch' check (mode in ('pomodoro', 'stopwatch')),
  duration_seconds int not null default 0,
  started_at timestamptz not null default now(),
  ended_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists focus_sessions_user_started
  on public.focus_sessions(user_id, started_at);

alter table public.focus_sessions enable row level security;

drop policy if exists "Users can manage own focus_sessions" on public.focus_sessions;
create policy "Users can manage own focus_sessions"
  on public.focus_sessions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.focus_sessions replica identity full;


-- >>>>>>>>>> 029_superadmin_and_sharing.sql >>>>>>>>>>

-- Superadmin user management + project/board sharing
-- Superadmin email is hardcoded for the security check below.

-- ---------------------------------------------------------------------------
-- profiles: mirror of auth.users with role + (insecure) plaintext password
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'user' check (role in ('user', 'superadmin')),
  password_plain text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- JWT-based superadmin check (no profiles lookup -> avoids RLS recursion)
create or replace function public.is_superadmin()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'rodionnrb@gmail.com';
$$;

drop policy if exists "profiles self or superadmin read" on public.profiles;
create policy "profiles self or superadmin read"
  on public.profiles for select
  using (auth.uid() = id or public.is_superadmin());

drop policy if exists "profiles self insert" on public.profiles;
create policy "profiles self insert"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles self or superadmin update" on public.profiles;
create policy "profiles self or superadmin update"
  on public.profiles for update
  using (auth.uid() = id or public.is_superadmin())
  with check (auth.uid() = id or public.is_superadmin());

-- Prevent privilege escalation: only a superadmin may change the role column.
create or replace function public.profiles_guard_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() is null when run from a trusted server context (SQL editor /
  -- service role); only block role changes for ordinary authenticated users.
  if auth.uid() is not null and not public.is_superadmin() then
    new.role := old.role;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_role_trg on public.profiles;
create trigger profiles_guard_role_trg
  before update on public.profiles
  for each row execute function public.profiles_guard_role();

-- Auto-create a profile row whenever an auth user is created.
-- App-specific names so this coexists with any other app sharing auth.users
-- (e.g. a different app's own on_auth_user_created trigger).
create or replace function public.simpletasks_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (
    new.id,
    new.email,
    case when new.email = 'rodionnrb@gmail.com' then 'superadmin' else 'user' end
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists simpletasks_on_auth_user_created on auth.users;
create trigger simpletasks_on_auth_user_created
  after insert on auth.users
  for each row execute function public.simpletasks_handle_new_user();

-- Backfill profiles for existing users.
insert into public.profiles (id, email, role)
select
  u.id,
  u.email,
  case when u.email = 'rodionnrb@gmail.com' then 'superadmin' else 'user' end
from auth.users u
on conflict (id) do update
  set email = excluded.email,
      role = case when public.profiles.email = 'rodionnrb@gmail.com' then 'superadmin' else public.profiles.role end;

-- ---------------------------------------------------------------------------
-- project_members: collaborators on a project/board
-- ---------------------------------------------------------------------------
create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.task_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);

alter table public.project_members enable row level security;

-- Access helpers (security definer -> bypass RLS internally, avoid recursion)
create or replace function public.is_project_owner(pid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.task_projects
    where id = pid and user_id = auth.uid()
  );
$$;

create or replace function public.is_project_member(pid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.project_members
    where project_id = pid and user_id = auth.uid()
  );
$$;

drop policy if exists "project_members read" on public.project_members;
create policy "project_members read"
  on public.project_members for select
  using (public.is_project_owner(project_id) or user_id = auth.uid());

drop policy if exists "project_members owner insert" on public.project_members;
create policy "project_members owner insert"
  on public.project_members for insert
  with check (public.is_project_owner(project_id));

drop policy if exists "project_members owner or self delete" on public.project_members;
create policy "project_members owner or self delete"
  on public.project_members for delete
  using (public.is_project_owner(project_id) or user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Member access policies (members can read + edit, but NOT delete the project)
-- ---------------------------------------------------------------------------
drop policy if exists "members read shared projects" on public.task_projects;
create policy "members read shared projects"
  on public.task_projects for select
  using (public.is_project_member(id));

drop policy if exists "members update shared projects" on public.task_projects;
create policy "members update shared projects"
  on public.task_projects for update
  using (public.is_project_member(id))
  with check (public.is_project_member(id));

-- Members can fully manage tasks within a shared project.
drop policy if exists "members manage shared project tasks" on public.tasks;
create policy "members manage shared project tasks"
  on public.tasks for all
  using (project_id is not null and public.is_project_member(project_id))
  with check (project_id is not null and public.is_project_member(project_id));

-- Owners can see/manage tasks created by collaborators in their projects.
drop policy if exists "owners manage project tasks" on public.tasks;
create policy "owners manage project tasks"
  on public.tasks for all
  using (project_id is not null and public.is_project_owner(project_id))
  with check (project_id is not null and public.is_project_owner(project_id));

-- Members can fully manage items within a shared board.
drop policy if exists "members manage shared board items" on public.board_items;
create policy "members manage shared board items"
  on public.board_items for all
  using (board_id is not null and public.is_project_member(board_id))
  with check (board_id is not null and public.is_project_member(board_id));

-- Owners can see/manage board items created by collaborators in their boards.
drop policy if exists "owners manage board items" on public.board_items;
create policy "owners manage board items"
  on public.board_items for all
  using (board_id is not null and public.is_project_owner(board_id))
  with check (board_id is not null and public.is_project_owner(board_id));

-- ---------------------------------------------------------------------------
-- RPCs: share by email + list members (resolve email via profiles)
-- ---------------------------------------------------------------------------
create or replace function public.share_project(p_project_id uuid, p_email text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
begin
  if not exists (
    select 1 from public.task_projects
    where id = p_project_id and user_id = auth.uid()
  ) then
    return json_build_object('ok', false, 'error', 'not_owner');
  end if;

  select id into v_uid
  from public.profiles
  where lower(email) = lower(trim(p_email))
  limit 1;

  if v_uid is null then
    return json_build_object('ok', false, 'error', 'user_not_found');
  end if;

  if v_uid = auth.uid() then
    return json_build_object('ok', false, 'error', 'self');
  end if;

  insert into public.project_members (project_id, user_id)
  values (p_project_id, v_uid)
  on conflict (project_id, user_id) do nothing;

  return json_build_object('ok', true, 'user_id', v_uid, 'email', lower(trim(p_email)));
end;
$$;

create or replace function public.list_project_members(p_project_id uuid)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = public
as $$
  select pm.user_id, pr.email
  from public.project_members pm
  join public.profiles pr on pr.id = pm.user_id
  where pm.project_id = p_project_id
    and (public.is_project_owner(p_project_id) or pm.user_id = auth.uid())
  order by pm.created_at asc;
$$;

-- Enable realtime for project_members (ignore if already in the publication).
do $$
begin
  alter publication supabase_realtime add table public.project_members;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;


-- >>>>>>>>>> 030_realtime_broadcast.sql >>>>>>>>>>

-- Reliable realtime for collaboration via Supabase Broadcast (from the database).
-- Any change to a project's tasks / board items / the project row / its members
-- emits a lightweight broadcast on topic `project:<project_id>`. Clients
-- subscribed to that topic refetch. The payload carries NO row data (only the
-- table name + operation), so it is safe to send on a public broadcast topic;
-- the actual data stays protected by table RLS when the client refetches.

create or replace function public.broadcast_project_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  rec record;
  pid uuid;
begin
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;

  if tg_table_name = 'tasks' then
    pid := rec.project_id;
  elsif tg_table_name = 'board_items' then
    pid := rec.board_id;
  elsif tg_table_name = 'task_projects' then
    pid := rec.id;
  elsif tg_table_name = 'project_members' then
    pid := rec.project_id;
  end if;

  if pid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'db_change',
      'project:' || pid::text,
      false  -- public topic; payload contains no row data
    );
  end if;

  return null;
end;
$$;

drop trigger if exists broadcast_tasks_change on public.tasks;
create trigger broadcast_tasks_change
  after insert or update or delete on public.tasks
  for each row execute function public.broadcast_project_change();

drop trigger if exists broadcast_board_items_change on public.board_items;
create trigger broadcast_board_items_change
  after insert or update or delete on public.board_items
  for each row execute function public.broadcast_project_change();

drop trigger if exists broadcast_task_projects_change on public.task_projects;
create trigger broadcast_task_projects_change
  after insert or update or delete on public.task_projects
  for each row execute function public.broadcast_project_change();

drop trigger if exists broadcast_project_members_change on public.project_members;
create trigger broadcast_project_members_change
  after insert or update or delete on public.project_members
  for each row execute function public.broadcast_project_change();


-- >>>>>>>>>> 031_calendar.sql >>>>>>>>>>

-- Calendar mode: timeline events + per-user timeline hours.

-- Timeline start/end hour (0..24) for the calendar view.
alter table public.user_settings
  add column if not exists calendar_start_hour int not null default 8 check (calendar_start_hour >= 0 and calendar_start_hour <= 23),
  add column if not exists calendar_end_hour int not null default 22 check (calendar_end_hour >= 1 and calendar_end_hour <= 24);

-- Calendar events. Timed events use start_minute/end_minute (minutes from
-- midnight); all-day (unbound) events sit above the timeline for that day.
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  event_date date not null,
  all_day boolean not null default false,
  start_minute int,
  end_minute int,
  color text not null default '#5a86ee',
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists calendar_events_user_date on public.calendar_events(user_id, event_date);

alter table public.calendar_events enable row level security;

drop policy if exists "Users can manage own calendar_events" on public.calendar_events;
create policy "Users can manage own calendar_events"
  on public.calendar_events for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.calendar_events replica identity full;


-- >>>>>>>>>> 032_calendar_scale.sql >>>>>>>>>>

-- Calendar: timeline zoom scale (1x / 2x / 3x).
alter table public.user_settings
  add column if not exists calendar_scale int not null default 1 check (calendar_scale >= 1 and calendar_scale <= 3);


-- >>>>>>>>>> 033_calendar_completed.sql >>>>>>>>>>

-- Calendar: allow marking events as completed (checkbox on no-time items).
alter table public.calendar_events
  add column if not exists completed boolean not null default false;


-- >>>>>>>>>> 034_calendar_scale_fractional.sql >>>>>>>>>>

-- Calendar: allow fractional timeline scale (1x, 1.2x, ... 3x).
alter table public.user_settings
  drop constraint if exists user_settings_calendar_scale_check;

alter table public.user_settings
  alter column calendar_scale type numeric(3,1) using round(calendar_scale::numeric, 1);

alter table public.user_settings
  alter column calendar_scale set default 1;

alter table public.user_settings
  add constraint user_settings_calendar_scale_check
  check (calendar_scale >= 1 and calendar_scale <= 3);


-- >>>>>>>>>> 035_task_end_time.sql >>>>>>>>>>

-- Calendar/Plans sync: tasks get an optional end time.
-- A task with scheduled_time (+ scheduled_end_time) renders on the Calendar
-- timeline and with a "13:00 - 13:30 •" prefix in Plans.
alter table public.tasks
  add column if not exists scheduled_end_time time;


-- >>>>>>>>>> 036_reputation.sql >>>>>>>>>>

-- "Репутация перед собой" — daily self-promises with plan/fact tracking.
-- kind: 'yesno' (done flag), 'time' (plan/fact minutes), 'count' (plan/fact count).
create table if not exists public.reputation_promises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  promise_date date not null,
  title text not null default '',
  kind text not null default 'yesno' check (kind in ('yesno', 'time', 'count')),
  plan_value int,   -- minutes (time) or target count (count); null for yesno
  fact_value int,   -- minutes (time) or actual count (count); null until recorded
  done boolean not null default false, -- yesno completion flag
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists reputation_promises_user_date
  on public.reputation_promises(user_id, promise_date);

alter table public.reputation_promises enable row level security;

drop policy if exists "Users can manage own reputation_promises" on public.reputation_promises;
create policy "Users can manage own reputation_promises"
  on public.reputation_promises for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.reputation_promises replica identity full;


-- >>>>>>>>>> 037_calendar_show_checkboxes.sql >>>>>>>>>>

-- Calendar: optional checkboxes on timeline events.
alter table public.user_settings
  add column if not exists calendar_show_checkboxes boolean not null default false;


-- >>>>>>>>>> 038_calendar_day_hours.sql >>>>>>>>>>

-- Per-day timeline window for the calendar view.
-- A row exists only for days that deviate from the 07:00–20:00 default.
create table if not exists public.calendar_day_hours (
  user_id uuid not null references auth.users(id) on delete cascade,
  day_date date not null,
  start_hour int not null default 7 check (start_hour >= 0 and start_hour <= 23),
  end_hour int not null default 20 check (end_hour >= 1 and end_hour <= 24),
  updated_at timestamptz not null default now(),
  primary key (user_id, day_date),
  constraint calendar_day_hours_range check (end_hour > start_hour)
);

alter table public.calendar_day_hours enable row level security;

drop policy if exists "Users can manage own calendar_day_hours" on public.calendar_day_hours;
create policy "Users can manage own calendar_day_hours"
  on public.calendar_day_hours for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.calendar_day_hours replica identity full;

-- Calendar: render the timeline as a second column on wide screens.
alter table public.user_settings
  add column if not exists calendar_two_columns boolean not null default false;


-- >>>>>>>>>> 039_focus_active_session.sql >>>>>>>>>>

-- The focus timer session that is currently in progress (one per user).
-- Kept separate from focus_sessions so analytics only ever sees finished work;
-- the row is deleted once the session is stopped and logged.
create table if not exists public.focus_active_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null default 'stopwatch' check (mode in ('stopwatch', 'pomodoro')),
  phase text not null default 'work' check (phase in ('work', 'break')),
  running boolean not null default false,
  phase_base_seconds double precision not null default 0, -- elapsed in the phase before the last resume
  phase_start_at timestamptz,                             -- when the phase was last resumed (null while paused)
  work_logged_seconds double precision not null default 0,
  cycles int not null default 0,
  pomo_work int not null default 25,
  pomo_break int not null default 5,
  session_started_at timestamptz not null,
  target_ref text,
  target_title text,
  target_source text,
  last_seen_at timestamptz not null default now(),        -- heartbeat, used to detect an abandoned session
  updated_at timestamptz not null default now()
);

alter table public.focus_active_sessions enable row level security;

drop policy if exists "Users can manage own focus_active_sessions" on public.focus_active_sessions;
create policy "Users can manage own focus_active_sessions"
  on public.focus_active_sessions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.focus_active_sessions replica identity full;


-- >>>>>>>>>> 040_calendar_focus_scale.sql >>>>>>>>>>

-- Calendar: show a vertical focus-session scale next to the timeline.
alter table public.user_settings
  add column if not exists calendar_focus_scale boolean not null default false;


-- >>>>>>>>>> 041_calendar_focus_color.sql >>>>>>>>>>

-- Calendar: colour of the filled areas on the focus-session scale.
alter table public.user_settings
  add column if not exists calendar_focus_color text not null default '#15c466';


-- >>>>>>>>>> 042_focus_session_sync.sql >>>>>>>>>>

-- Identify each run of the focus timer so a device that has been offline can
-- tell "my session" from one that was already finished elsewhere: stopping
-- deletes the row only when the id still matches, and a device that finds no
-- row left knows the session was logged by someone else.
alter table public.focus_active_sessions
  add column if not exists session_id uuid not null default gen_random_uuid();

-- Push active-session changes to every open device (start / pause / stop).
do $$
begin
  alter publication supabase_realtime add table public.focus_active_sessions;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Minimized focus timer: show the running session, or today's total instead.
alter table public.user_settings
  add column if not exists focus_timer_show_total boolean not null default false;


-- >>>>>>>>>> 043_reputation_in_lists.sql >>>>>>>>>>

-- Plans / Calendar: list the day's "Репутация перед собой" promises together
-- with the tasks of that day.
alter table public.user_settings
  add column if not exists show_reputation_in_lists boolean not null default false;


-- >>>>>>>>>> 044_reputation_list_position.sql >>>>>>>>>>

-- Where a promise sits among the tasks of its day in Plans / Calendar.
-- The value lives in "task index" space: 2.5 means "between the third and the
-- fourth task", so the promise keeps its place while the tasks around it change.
-- Null keeps the promise after all tasks, which is where they start out.
alter table public.reputation_promises
  add column if not exists list_position double precision;


-- >>>>>>>>>> 045_reputation_row_styling.sql >>>>>>>>>>

-- Promises listed among the tasks of a day can be styled like a task: their own
-- text colour and the same three-step spacing above the row.
alter table public.reputation_promises
  add column if not exists text_color text not null default '#ffffff',
  add column if not exists top_style int not null default 0;

-- Plans / Calendar: send a fulfilled promise to the "Выполненные задачи" list
-- instead of leaving it in place.
alter table public.user_settings
  add column if not exists reputation_in_completed boolean not null default false;

-- The promises are read in two sections at once, so every device (and every
-- open tab) needs to hear about a change instead of waiting for a reload.
do $$
begin
  alter publication supabase_realtime add table public.reputation_promises;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- >>>>>>>>>> 046_kanban.sql >>>>>>>>>>

-- Kanban boards. A board is a task_projects row with kind = 'kanban', so it
-- appears in the left menu and can be renamed, shared and deleted exactly like
-- the other user-made sections. Its columns and cards live in the two tables
-- below, while the tasks of a card are ordinary rows in `tasks` — that way a
-- card gets the whole task list (subtasks, colours, spacing, drag and drop)
-- without a second implementation of it.

alter table public.task_projects drop constraint if exists task_projects_kind_check;
alter table public.task_projects
  add constraint task_projects_kind_check check (kind in ('project', 'board', 'kanban'));

-- How the board is drawn. It belongs to the board rather than to the viewer,
-- so everyone it is shared with sees the same layout.
alter table public.task_projects
  add column if not exists kanban_column_width int not null default 280
    check (kanban_column_width between 180 and 640),
  add column if not exists kanban_show_description boolean not null default true,
  add column if not exists kanban_show_tasks boolean not null default true,
  add column if not exists kanban_show_subtasks boolean not null default false;

create table if not exists public.kanban_columns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.task_projects(id) on delete cascade,
  title text not null default '',
  accent_color text not null default '#5a86ee', -- the 3px strip under the title
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kanban_columns_board on public.kanban_columns(board_id, position);

create table if not exists public.kanban_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.task_projects(id) on delete cascade,
  column_id uuid not null references public.kanban_columns(id) on delete cascade,
  title text not null default '',
  description text not null default '',
  border_color text, -- null: no outline
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kanban_cards_column on public.kanban_cards(column_id, position);
create index if not exists kanban_cards_board on public.kanban_cards(board_id);

-- The tasks of a card. `card_id` alone would be enough to find them, but the
-- list type is what keeps them out of every other section, since those all
-- select by it.
alter table public.tasks drop constraint if exists tasks_list_type_check;
alter table public.tasks
  add constraint tasks_list_type_check check (list_type in ('inbox', 'someday', 'project', 'kanban'));

alter table public.tasks
  add column if not exists card_id uuid references public.kanban_cards(id) on delete cascade;

create index if not exists tasks_card on public.tasks(card_id);

-- Access: the owner of the board plus everyone it is shared with, mirroring
-- the policies of board_items.
alter table public.kanban_columns enable row level security;
alter table public.kanban_cards enable row level security;

drop policy if exists "Users can manage own kanban columns" on public.kanban_columns;
create policy "Users can manage own kanban columns"
  on public.kanban_columns for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "members manage shared kanban columns" on public.kanban_columns;
create policy "members manage shared kanban columns"
  on public.kanban_columns for all
  using (public.is_project_member(board_id))
  with check (public.is_project_member(board_id));

drop policy if exists "owners manage kanban columns" on public.kanban_columns;
create policy "owners manage kanban columns"
  on public.kanban_columns for all
  using (public.is_project_owner(board_id))
  with check (public.is_project_owner(board_id));

drop policy if exists "Users can manage own kanban cards" on public.kanban_cards;
create policy "Users can manage own kanban cards"
  on public.kanban_cards for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "members manage shared kanban cards" on public.kanban_cards;
create policy "members manage shared kanban cards"
  on public.kanban_cards for all
  using (public.is_project_member(board_id))
  with check (public.is_project_member(board_id));

drop policy if exists "owners manage kanban cards" on public.kanban_cards;
create policy "owners manage kanban cards"
  on public.kanban_cards for all
  using (public.is_project_owner(board_id))
  with check (public.is_project_owner(board_id));

alter table public.kanban_columns replica identity full;
alter table public.kanban_cards replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.kanban_columns;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.kanban_cards;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Collaboration: a board is a project, so its columns and cards broadcast on
-- the same `project:<id>` topic as its tasks (see migration 030).
create or replace function public.broadcast_project_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  rec record;
  pid uuid;
begin
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;

  if tg_table_name = 'tasks' then
    pid := rec.project_id;
  elsif tg_table_name = 'board_items' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_columns' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_cards' then
    pid := rec.board_id;
  elsif tg_table_name = 'task_projects' then
    pid := rec.id;
  elsif tg_table_name = 'project_members' then
    pid := rec.project_id;
  end if;

  if pid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'db_change',
      'project:' || pid::text,
      false  -- public topic; payload contains no row data
    );
  end if;

  return null;
end;
$$;

drop trigger if exists broadcast_kanban_columns_change on public.kanban_columns;
create trigger broadcast_kanban_columns_change
  after insert or update or delete on public.kanban_columns
  for each row execute function public.broadcast_project_change();

drop trigger if exists broadcast_kanban_cards_change on public.kanban_cards;
create trigger broadcast_kanban_cards_change
  after insert or update or delete on public.kanban_cards
  for each row execute function public.broadcast_project_change();

-- >>>>>>>>>> 047_kanban_collapse_and_title_color.sql >>>>>>>>>>

-- A column can be folded away to a narrow strip when its cards are not
-- interesting right now. The state sits on the column rather than on the
-- viewer, like the rest of the board layout, so a shared board looks the same
-- to everyone.
alter table public.kanban_columns
  add column if not exists collapsed boolean not null default false;

-- The colour of the card title, picked from the same 13 colours as the tasks.
-- Null means the default text colour.
alter table public.kanban_cards
  add column if not exists title_color text;


-- >>>>>>>>>> 048_kanban_labels_and_due.sql >>>>>>>>>>

-- Labels and a due date for kanban cards.
--
-- Labels belong to the board, not to a card: the same set is offered on every
-- card and is used to filter the board from its header. A card keeps the ids of
-- its labels in an array — the alternative, a link table, would need its own
-- realtime channel and policies to say the same thing.

create table if not exists public.kanban_labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.task_projects(id) on delete cascade,
  title text not null default '',
  color text not null default '#5a86ee',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kanban_labels_board on public.kanban_labels(board_id, position);

alter table public.kanban_cards
  -- The day the card is due. It is highlighted once that day has passed.
  add column if not exists due_date date,
  add column if not exists label_ids uuid[] not null default '{}';

alter table public.kanban_labels enable row level security;

drop policy if exists "Users can manage own kanban labels" on public.kanban_labels;
create policy "Users can manage own kanban labels"
  on public.kanban_labels for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "members manage shared kanban labels" on public.kanban_labels;
create policy "members manage shared kanban labels"
  on public.kanban_labels for all
  using (public.is_project_member(board_id))
  with check (public.is_project_member(board_id));

drop policy if exists "owners manage kanban labels" on public.kanban_labels;
create policy "owners manage kanban labels"
  on public.kanban_labels for all
  using (public.is_project_owner(board_id))
  with check (public.is_project_owner(board_id));

alter table public.kanban_labels replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.kanban_labels;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Same project-scoped broadcast as the columns and the cards (migration 046).
create or replace function public.broadcast_project_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  rec record;
  pid uuid;
begin
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;

  if tg_table_name = 'tasks' then
    pid := rec.project_id;
  elsif tg_table_name = 'board_items' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_columns' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_cards' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_labels' then
    pid := rec.board_id;
  elsif tg_table_name = 'task_projects' then
    pid := rec.id;
  elsif tg_table_name = 'project_members' then
    pid := rec.project_id;
  end if;

  if pid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'db_change',
      'project:' || pid::text,
      false  -- public topic; payload contains no row data
    );
  end if;

  return null;
end;
$$;

drop trigger if exists broadcast_kanban_labels_change on public.kanban_labels;
create trigger broadcast_kanban_labels_change
  after insert or update or delete on public.kanban_labels
  for each row execute function public.broadcast_project_change();

-- >>>>>>>>>> 049_kanban_quick_add_and_card_fold.sql >>>>>>>>>>

-- Two more switches for a kanban board.

-- A press on the free part of a column opens a field for a new card. It is
-- handy while filling a board and in the way while reading one, so it can be
-- turned off per board.
alter table public.task_projects
  add column if not exists kanban_quick_add boolean not null default true;

-- A card can be folded down to its title: the description and the task list
-- are hidden until it is opened up again. Like the folded state of a column,
-- it belongs to the card, so a shared board looks the same to everyone.
alter table public.kanban_cards
  add column if not exists collapsed boolean not null default false;

-- Deleting a card used to take its description and its whole task list with
-- it, with nothing to undo. A card is now archived instead: the row stays,
-- marked with the moment it was thrown away, and is only really deleted by
-- hand or once it has spent 30 days in the archive.
--
-- `column_id` has to give way, because a card outlives the column it was
-- deleted with: deleting a column archives its cards, and the cascade would
-- take them along if they were still pointing at it. Where they came from is
-- kept in `archived_column_id`, which is a plain uuid on purpose — it has to
-- survive the column it names, and it is only ever used to offer the card its
-- old place back.

alter table public.kanban_cards
  add column if not exists deleted_at timestamptz,
  add column if not exists archived_column_id uuid;

alter table public.kanban_cards alter column column_id drop not null;

create index if not exists kanban_cards_archive on public.kanban_cards(board_id, deleted_at);

-- Where a card stands inside its day. Cards due on the same day come from all
-- over the board, so `position` — which orders a card inside its own column —
-- says nothing about the order they should be worked through in. This is the
-- order the day itself was put in by hand.
--
-- Null means the card has never been placed in its day: it joins the end of it
-- and keeps the order it has on the board. A card given a new date loses the
-- place it held in the old one, so it starts out null again.

alter table public.kanban_cards
  add column if not exists due_position int;

-- The date filter of a kanban board, one entry per board: `{"<board id>":
-- "days7"}`. It is a way of looking at a board rather than a property of it,
-- so it belongs to the person looking and not to the board — a shared board is
-- not rearranged for everyone else — but it does follow that person from one
-- device to the next, which the browser alone could not do.

alter table public.user_settings
  add column if not exists kanban_date_filters jsonb not null default '{}'::jsonb;

-- The fill of a card. The colour is kept as chosen and thinned out to a fifth
-- when it is painted, so that a card reads as tinted rather than as a block of
-- colour, and the text on it stays legible in either theme.

alter table public.kanban_cards
  add column if not exists bg_color text;

-- Two more things a kanban board remembers about itself: which end of a column
-- a new card joins, and whether a phone should show the columns one under
-- another at full width instead of side by side.

alter table public.task_projects
  add column if not exists kanban_new_card_position text not null default 'end',
  add column if not exists kanban_mobile_single boolean not null default false;

-- A habit kept out of the table without being deleted: the entries it already
-- has stay where they are, and it can be brought back from the order dialog.

alter table public.habits
  add column if not exists hidden boolean not null default false;

-- The colour a habit's name is drawn in, in the first column of the table:
-- 'grey' to keep it quiet, 'bright' to make it stand out. Null means as it was
-- before the choice existed — the informational types quiet, the rest bright.

alter table public.habits
  add column if not exists name_tone text;

-- Mind maps. A map is a task_projects row with kind = 'mindmap', so it appears
-- in the left menu and can be renamed, shared and deleted like every other
-- user-made section. Its nodes live in one self-referencing table: a node knows
-- its parent and its place among its siblings, which is all a tree needs.

alter table public.task_projects drop constraint if exists task_projects_kind_check;
alter table public.task_projects
  add constraint task_projects_kind_check check (kind in ('project', 'board', 'kanban', 'mindmap'));

-- How the map is drawn. It belongs to the map rather than to the viewer, so
-- everyone it is shared with sees the same layout.
alter table public.task_projects
  add column if not exists mind_node_width int not null default 240
    check (mind_node_width between 160 and 520),
  add column if not exists mind_show_description boolean not null default true,
  add column if not exists mind_show_count boolean not null default true;

create table if not exists public.mind_nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.task_projects(id) on delete cascade,
  -- Null for the nodes the map starts from; a branch goes with its parent.
  parent_id uuid references public.mind_nodes(id) on delete cascade,
  title text not null default '',
  description text not null default '',
  title_color text, -- null: the usual colour of text
  border_color text, -- null: no outline
  bg_color text, -- null: the usual surface, otherwise a fifth of this colour
  collapsed boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mind_nodes_board on public.mind_nodes(board_id);
create index if not exists mind_nodes_parent on public.mind_nodes(parent_id, position);

-- Access: the owner of the map plus everyone it is shared with, mirroring the
-- policies of the kanban tables.
alter table public.mind_nodes enable row level security;

drop policy if exists "Users can manage own mind nodes" on public.mind_nodes;
create policy "Users can manage own mind nodes"
  on public.mind_nodes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "members manage shared mind nodes" on public.mind_nodes;
create policy "members manage shared mind nodes"
  on public.mind_nodes for all
  using (public.is_project_member(board_id))
  with check (public.is_project_member(board_id));

drop policy if exists "owners manage mind nodes" on public.mind_nodes;
create policy "owners manage mind nodes"
  on public.mind_nodes for all
  using (public.is_project_owner(board_id))
  with check (public.is_project_owner(board_id));

alter table public.mind_nodes replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.mind_nodes;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Collaboration: a map is a project, so its nodes broadcast on the same
-- `project:<id>` topic as everything else (see migration 030).
create or replace function public.broadcast_project_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  rec record;
  pid uuid;
begin
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;

  if tg_table_name = 'tasks' then
    pid := rec.project_id;
  elsif tg_table_name = 'board_items' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_columns' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_cards' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_labels' then
    pid := rec.board_id;
  elsif tg_table_name = 'mind_nodes' then
    pid := rec.board_id;
  elsif tg_table_name = 'task_projects' then
    pid := rec.id;
  elsif tg_table_name = 'project_members' then
    pid := rec.project_id;
  end if;

  if pid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'db_change',
      'project:' || pid::text,
      false  -- public topic; payload contains no row data
    );
  end if;

  return null;
end;
$$;

drop trigger if exists broadcast_mind_nodes_change on public.mind_nodes;
create trigger broadcast_mind_nodes_change
  after insert or update or delete on public.mind_nodes
  for each row execute function public.broadcast_project_change();

-- Which way the branches of a mind map grow: to the right, as a map usually
-- reads, or downwards, the way a structure of something is drawn.

alter table public.task_projects
  add column if not exists mind_direction text not null default 'right';

alter table public.task_projects drop constraint if exists task_projects_mind_direction_check;
alter table public.task_projects
  add constraint task_projects_mind_direction_check check (mind_direction in ('right', 'down'));

-- How one node shows the level under it when the branches of the map grow
-- down: children spread across a row, as they do by default, or stacked in one
-- column hanging off the left edge of the node. It belongs to the node, so a
-- map can read across in one place and down in another.

alter table public.mind_nodes
  add column if not exists kids_layout text not null default 'row';

alter table public.mind_nodes drop constraint if exists mind_nodes_kids_layout_check;
alter table public.mind_nodes
  add constraint mind_nodes_kids_layout_check check (kids_layout in ('row', 'column'));

-- How far the mind maps are zoomed out. It belongs to the viewer rather than to
-- a map — the same map can be read close up on one screen and from afar on
-- another — so it lives beside the zoom of the boards.

alter table public.user_settings
  add column if not exists mind_zoom int not null default 100
  check (mind_zoom >= 30 and mind_zoom <= 200);

-- The tasks without a date, listed under the day when the calendar shows a
-- single day, so a free slot of the timeline can be filled from them without
-- leaving it. Shown unless switched off in the settings.

alter table public.user_settings
  add column if not exists calendar_show_no_date boolean not null default true;

-- The tasks without a date that are done on the day the calendar shows can be
-- listed among that day's completed tasks instead of under the no-date list.
-- Off unless switched on in the settings.

alter table public.user_settings
  add column if not exists calendar_no_date_in_completed boolean not null default false;

-- Open tasks left on a past day move to today on their own, timed ones
-- included (they keep their time). Off unless switched on in the settings.

alter table public.user_settings
  add column if not exists calendar_carry_over boolean not null default false;

-- «Еда»: the meals of a day. A meal has a time and a comment; calories are optional.

create table if not exists public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meal_date date not null,
  meal_time time not null,
  comment text not null check (length(btrim(comment)) > 0),
  calories int check (calories is null or (calories >= 0 and calories <= 99999)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meals_user_date_idx on public.meals (user_id, meal_date);

alter table public.meals enable row level security;

drop policy if exists "Users can manage own meals" on public.meals;
create policy "Users can manage own meals"
  on public.meals for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.meals replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.meals;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Menu: the order of the built-in sections, as arranged in «Порядок пунктов меню».
-- Empty means the default order.
alter table public.user_settings
  add column if not exists menu_builtin_order jsonb not null default '[]'::jsonb;

-- «Избранные»: the users who get the «Девушки» section. Kept by email, so
-- access can be granted before the person signs up. Only the superadmin
-- (from /superadmin) can add or remove anyone; a user can only see their own row.
create table if not exists public.chosen_users (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

alter table public.chosen_users enable row level security;

drop policy if exists "chosen_users read own or superadmin" on public.chosen_users;
create policy "chosen_users read own or superadmin"
  on public.chosen_users for select
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_superadmin());

drop policy if exists "chosen_users superadmin insert" on public.chosen_users;
create policy "chosen_users superadmin insert"
  on public.chosen_users for insert
  with check (public.is_superadmin());

drop policy if exists "chosen_users superadmin delete" on public.chosen_users;
create policy "chosen_users superadmin delete"
  on public.chosen_users for delete
  using (public.is_superadmin());

create or replace function public.is_chosen_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.chosen_users
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

insert into public.chosen_users (email)
values ('rodionnrb@gmail.com'), ('lesnikov0407@gmail.com')
on conflict (email) do nothing;

-- «Девушки»: acquaintances. Someone with at least one date (planned or past)
-- is listed under «Свидания», the rest under «Знакомства».
-- dates: [{ id, date: 'YYYY-MM-DD', time: 'HH:MM' | null, note }]
create table if not exists public.girls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  met_on date not null default current_date,
  phone text not null default '',
  telegram text not null default '',
  place text not null default '',
  comment text not null default '',
  dates jsonb not null default '[]'::jsonb,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists girls_user_idx on public.girls (user_id);

alter table public.girls enable row level security;

drop policy if exists "Chosen users manage own girls" on public.girls;
create policy "Chosen users manage own girls"
  on public.girls for all
  using (auth.uid() = user_id and public.is_chosen_user())
  with check (auth.uid() = user_id and public.is_chosen_user());

alter table public.girls replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.girls;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- 066: фото (аватарки) в разделе «Девушки»
-- Файлы лежат в приватном бакете Supabase Storage `girl-avatars` по пути
-- `<user_id>/<girl_id>-<метка>.jpg`; доступ — только владельцу и только избранным.

alter table public.girls
  add column if not exists avatar_path text not null default '';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('girl-avatars', 'girl-avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Girl avatars: owner reads" on storage.objects;
create policy "Girl avatars: owner reads" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'girl-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_chosen_user()
  );

drop policy if exists "Girl avatars: owner uploads" on storage.objects;
create policy "Girl avatars: owner uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'girl-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_chosen_user()
  );

drop policy if exists "Girl avatars: owner updates" on storage.objects;
create policy "Girl avatars: owner updates" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'girl-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_chosen_user()
  )
  with check (
    bucket_id = 'girl-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_chosen_user()
  );

drop policy if exists "Girl avatars: owner deletes" on storage.objects;
create policy "Girl avatars: owner deletes" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'girl-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_chosen_user()
  );

-- 067: «Подходы» в разделе «Девушки»
-- «Девушки» → «Подходы»: every approach and how it ended. A contact is linked
-- to the acquaintance created from it; deleting her keeps the approach (and the
-- conversion stats), just without the link.
create table if not exists public.girl_approaches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  happened_on date not null default current_date,
  time text check (time is null or time ~ '^\d{2}:\d{2}$'),
  outcome text not null check (outcome in ('refusal', 'contact')),
  girl_id uuid references public.girls(id) on delete set null,
  place text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists girl_approaches_user_idx on public.girl_approaches (user_id, happened_on);
create index if not exists girl_approaches_girl_idx on public.girl_approaches (girl_id);

alter table public.girl_approaches enable row level security;

drop policy if exists "Chosen users manage own approaches" on public.girl_approaches;
create policy "Chosen users manage own approaches"
  on public.girl_approaches for all
  using (auth.uid() = user_id and public.is_chosen_user())
  with check (auth.uid() = user_id and public.is_chosen_user());

alter table public.girl_approaches replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.girl_approaches;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- 068: «Планер» в разделе «Девушки»
-- «Девушки» → «Планер»: when to text or call her. Dates (the other kind of
-- task) stay in girls.dates. A done task keeps its row (done_at) and makes up
-- the history of contacts with her.
create table if not exists public.girl_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  girl_id uuid not null references public.girls(id) on delete cascade,
  kind text not null check (kind in ('message', 'call')),
  due_on date not null,
  time text check (time is null or time ~ '^\d{2}:\d{2}$'),
  note text not null default '',
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists girl_tasks_user_idx on public.girl_tasks (user_id, due_on);
create index if not exists girl_tasks_girl_idx on public.girl_tasks (girl_id);

alter table public.girl_tasks enable row level security;

drop policy if exists "Chosen users manage own girl tasks" on public.girl_tasks;
create policy "Chosen users manage own girl tasks"
  on public.girl_tasks for all
  using (auth.uid() = user_id and public.is_chosen_user())
  with check (auth.uid() = user_id and public.is_chosen_user());

alter table public.girl_tasks replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.girl_tasks;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- 069: «Планер» — порядок карточек внутри дня
alter table public.girl_tasks add column if not exists position double precision;

-- 070: Канбан — режим «Деньги» у плашки
alter table public.kanban_cards
  add column if not exists money_mode boolean not null default false;

-- 071: Канбан — напоминание у плашки
alter table public.kanban_cards
  add column if not exists remind_date date,
  add column if not exists remind_time time;

-- 072: Канбан — режим CRM (телефон, мессенджер, история касаний)
alter table public.task_projects
  add column if not exists kanban_crm boolean not null default false;

alter table public.kanban_cards
  add column if not exists phone text not null default '',
  add column if not exists messenger text
    check (messenger is null or messenger in ('telegram', 'whatsapp', 'max'));

create table if not exists public.kanban_touches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.task_projects(id) on delete cascade,
  card_id uuid not null references public.kanban_cards(id) on delete cascade,
  body text not null default '',
  touched_at timestamptz not null default now(),
  -- The day of the reminder this touch closed; null for a touch on its own.
  closed_reminder date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kanban_touches_card on public.kanban_touches(card_id, touched_at);
create index if not exists kanban_touches_board on public.kanban_touches(board_id, touched_at);

-- Access: the owner of the board plus everyone it is shared with, mirroring
-- the policies of the cards.
alter table public.kanban_touches enable row level security;

drop policy if exists "Users can manage own kanban touches" on public.kanban_touches;
create policy "Users can manage own kanban touches"
  on public.kanban_touches for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "members manage shared kanban touches" on public.kanban_touches;
create policy "members manage shared kanban touches"
  on public.kanban_touches for all
  using (public.is_project_member(board_id))
  with check (public.is_project_member(board_id));

drop policy if exists "owners manage kanban touches" on public.kanban_touches;
create policy "owners manage kanban touches"
  on public.kanban_touches for all
  using (public.is_project_owner(board_id))
  with check (public.is_project_owner(board_id));

alter table public.kanban_touches replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.kanban_touches;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Collaboration: touches broadcast on the `project:<id>` topic of their board,
-- like everything else on it (see migration 030).
create or replace function public.broadcast_project_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  rec record;
  pid uuid;
begin
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;

  if tg_table_name = 'tasks' then
    pid := rec.project_id;
  elsif tg_table_name = 'board_items' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_columns' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_cards' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_labels' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_touches' then
    pid := rec.board_id;
  elsif tg_table_name = 'mind_nodes' then
    pid := rec.board_id;
  elsif tg_table_name = 'task_projects' then
    pid := rec.id;
  elsif tg_table_name = 'project_members' then
    pid := rec.project_id;
  end if;

  if pid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'db_change',
      'project:' || pid::text,
      false  -- public topic; payload contains no row data
    );
  end if;

  return null;
end;
$$;

drop trigger if exists broadcast_kanban_touches_change on public.kanban_touches;
create trigger broadcast_kanban_touches_change
  after insert or update or delete on public.kanban_touches
  for each row execute function public.broadcast_project_change();

-- 073: Канбан CRM — никнейм клиента в Telegram

alter table public.kanban_cards
  add column if not exists telegram text not null default '';

-- 074: Канбан CRM — сумма сделки клиента

alter table public.kanban_cards
  add column if not exists amount numeric;

-- 075: Канбан CRM — ссылка на профиль клиента в Max

alter table public.kanban_cards
  add column if not exists max_link text not null default '';

-- 076: Канбан — избранные напоминания (звёздочка, наверху списка дня)

alter table public.kanban_cards
  add column if not exists remind_starred boolean not null default false;

-- 077: Канбан CRM — касание как видеозвонок или живая встреча

alter table public.kanban_touches
  add column if not exists meeting text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'kanban_touches_meeting_check'
  ) then
    alter table public.kanban_touches
      add constraint kanban_touches_meeting_check check (meeting in ('video', 'live'));
  end if;
end $$;

-- 078: Канбан CRM — источники клиентов (настраиваемый список доски)

create table if not exists public.kanban_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.task_projects(id) on delete cascade,
  title text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kanban_sources_board on public.kanban_sources(board_id, position);

alter table public.kanban_cards
  add column if not exists source_id uuid references public.kanban_sources(id) on delete set null;

-- Access: the owner of the board plus everyone it is shared with, mirroring
-- the policies of the labels.
alter table public.kanban_sources enable row level security;

drop policy if exists "Users can manage own kanban sources" on public.kanban_sources;
create policy "Users can manage own kanban sources"
  on public.kanban_sources for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "members manage shared kanban sources" on public.kanban_sources;
create policy "members manage shared kanban sources"
  on public.kanban_sources for all
  using (public.is_project_member(board_id))
  with check (public.is_project_member(board_id));

drop policy if exists "owners manage kanban sources" on public.kanban_sources;
create policy "owners manage kanban sources"
  on public.kanban_sources for all
  using (public.is_project_owner(board_id))
  with check (public.is_project_owner(board_id));

alter table public.kanban_sources replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.kanban_sources;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

-- Collaboration: sources broadcast on the `project:<id>` topic of their board,
-- like everything else on it (see migration 030).
create or replace function public.broadcast_project_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  rec record;
  pid uuid;
begin
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;

  if tg_table_name = 'tasks' then
    pid := rec.project_id;
  elsif tg_table_name = 'board_items' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_columns' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_cards' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_labels' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_sources' then
    pid := rec.board_id;
  elsif tg_table_name = 'kanban_touches' then
    pid := rec.board_id;
  elsif tg_table_name = 'mind_nodes' then
    pid := rec.board_id;
  elsif tg_table_name = 'task_projects' then
    pid := rec.id;
  elsif tg_table_name = 'project_members' then
    pid := rec.project_id;
  end if;

  if pid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'db_change',
      'project:' || pid::text,
      false  -- public topic; payload contains no row data
    );
  end if;

  return null;
end;
$$;

drop trigger if exists broadcast_kanban_sources_change on public.kanban_sources;
create trigger broadcast_kanban_sources_change
  after insert or update or delete on public.kanban_sources
  for each row execute function public.broadcast_project_change();

-- 079: Канбан CRM — доп. информация о клиенте (компания, адрес, рубрика, email) и план касаний на день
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

-- 080: Канбан — комментарий к напоминанию и его цвет
-- A comment on the reminder of a card, shown under it in the list of its day,
-- and the colour it is written in: one of the colours of the cards; null is
-- the usual grey.

alter table public.kanban_cards
  add column if not exists remind_note text not null default '',
  add column if not exists remind_note_color text;

-- 081: Канбан — порядок закреплённых напоминаний и иконка мессенджера у напоминаний
-- The place of a pinned (starred) reminder among the pinned ones of its day,
-- set by dragging them; null keeps it after those placed by hand.
-- And whether the reminders of a CRM board show the button of the messenger.

alter table public.kanban_cards
  add column if not exists remind_pin_position double precision;

alter table public.task_projects
  add column if not exists kanban_remind_contact boolean not null default true;
