-- Morning Dashboard schema. Every row belongs to one auth user and row level security enforces it.

create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null default 'there' check (char_length(name) between 1 and 80),
  theme text not null default 'system' check (theme in ('system','light','dark')),
  units text not null default 'celsius' check (units in ('celsius','fahrenheit')),
  location_name text check (char_length(location_name) <= 120),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180)
);

create table public.tasks (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  notes text not null default '' check (char_length(notes) <= 2000),
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  due_at timestamptz,
  remind_at timestamptz,
  reminded_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.goals (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  date date not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  done boolean not null default false
);

create table public.notes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null default 'note' check (kind in ('note','idea','reminder','info')),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  pinned boolean not null default false,
  remind_at timestamptz,
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Timed events hold ISO instants; all-day events hold YYYY-MM-DD with an exclusive end.
create table public.events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  starts text not null,
  ends text not null,
  all_day boolean not null default false,
  location text not null default '' check (char_length(location) <= 200),
  check (starts ~ '^\d{4}-\d{2}-\d{2}(T[0-9:.]+Z)?$' and ends ~ '^\d{4}-\d{2}-\d{2}(T[0-9:.]+Z)?$'),
  check (case when all_day then ends > starts else ends >= starts end)
);

create table public.feeds (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  url text,
  host text,
  ics text not null check (octet_length(ics) <= 2097152),
  last_synced_at timestamptz,
  last_error text
);

create index tasks_user on public.tasks (user_id);
create index goals_user on public.goals (user_id, date);
create index notes_user on public.notes (user_id);
create index events_user on public.events (user_id, starts);
create index feeds_user on public.feeds (user_id);

-- Row level security: signed-in users see and change only their own rows.
alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.goals enable row level security;
alter table public.notes enable row level security;
alter table public.events enable row level security;
alter table public.feeds enable row level security;

revoke all on public.profiles, public.tasks, public.goals, public.notes, public.events, public.feeds from anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.tasks, public.goals, public.notes, public.events to authenticated;
-- A calendar address grants read access to that calendar, so the browser can never read it back.
grant select (id, user_id, name, host, ics, last_synced_at, last_error), insert (name, ics), update (last_error), delete
  on public.feeds to authenticated;

create policy own on public.profiles for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.tasks for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.goals for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.notes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.events for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.feeds for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Moving a reminder arms it again.
create function public.rearm_reminder() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.remind_at is distinct from old.remind_at and new.reminded_at is not distinct from old.reminded_at then
    new.reminded_at := null;
  end if;
  return new;
end $$;
create trigger tasks_rearm before update on public.tasks for each row execute function public.rearm_reminder();
create trigger notes_rearm before update on public.notes for each row execute function public.rearm_reminder();

create function public.touch_note() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.body is distinct from old.body or new.kind is distinct from old.kind then
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger notes_touch before update on public.notes for each row execute function public.touch_note();

create function public.limit_feeds() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.feeds where user_id = new.user_id) >= 10 then
    raise exception 'You can connect up to 10 calendars' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger feeds_limit before insert on public.feeds for each row execute function public.limit_feeds();

-- Sign-up is closed: only the first account, or an address the owner adds here, may register.
create table public.allowed_emails (email text primary key check (email = lower(email)));
alter table public.allowed_emails enable row level security;
revoke all on public.allowed_emails from anon, authenticated;

create function public.restrict_signup() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('restrict_signup'));
  if exists (select 1 from auth.users) and not exists (select 1 from public.allowed_emails where email = lower(new.email)) then
    raise exception 'Sign-up is closed on this dashboard';
  end if;
  return new;
end $$;
create trigger restrict_signup before insert on auth.users for each row execute function public.restrict_signup();

create function public.create_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, name)
  values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'name'), 80), ''), 'there'));
  return new;
end $$;
create trigger create_profile after insert on auth.users for each row execute function public.create_profile();

revoke execute on function public.restrict_signup(), public.create_profile() from public, anon, authenticated;
