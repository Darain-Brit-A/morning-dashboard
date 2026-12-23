alter table public.tasks add column repeat text check (repeat in ('daily','weekdays','weekly','monthly'));
