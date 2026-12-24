-- Privacy-first, daily aggregate usage statistics (zero PII).
-- Stores pure daily integer counters keyed by (day, scope, actor_role, event_type, dimension_key, dimension_value).

create table if not exists public.usage_daily_stats (
  day date not null default (timezone('utc', now()))::date,
  scope text not null check (scope in ('portal', 'public')),
  actor_role text not null check (actor_role in ('member', 'admin', 'public')),
  event_type text not null check (char_length(event_type) between 1 and 64),
  dimension_key text not null default '' check (char_length(dimension_key) <= 32),
  dimension_value text not null default '' check (char_length(dimension_value) <= 64),
  count integer not null default 0 check (count >= 0),
  primary key (day, scope, actor_role, event_type, dimension_key, dimension_value)
);

create index if not exists idx_usage_daily_stats_scope_day
  on public.usage_daily_stats (scope, day desc);

alter table public.usage_daily_stats enable row level security;

drop policy if exists "Admins can view usage daily stats" on public.usage_daily_stats;
create policy "Admins can view usage daily stats"
  on public.usage_daily_stats for select
  to authenticated
  using (coalesce(public.is_admin(), false));

-- No direct client INSERT/UPDATE/DELETE policies; writes go exclusively via service_role RPC.
grant select on public.usage_daily_stats to authenticated;

create or replace function public.increment_usage_stats(p_events jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.usage_daily_stats (
    day,
    scope,
    actor_role,
    event_type,
    dimension_key,
    dimension_value,
    count
  )
  select
    coalesce(e.day, (timezone('utc', now()))::date),
    e.scope,
    e.actor_role,
    e.event_type,
    coalesce(e.dimension_key, ''),
    coalesce(e.dimension_value, ''),
    sum(greatest(1, least(100, coalesce(e.delta, 1))))::integer
  from jsonb_to_recordset(coalesce(p_events, '[]'::jsonb)) as e(
    day date,
    scope text,
    actor_role text,
    event_type text,
    dimension_key text,
    dimension_value text,
    delta integer
  )
  where e.scope in ('portal', 'public')
    and e.actor_role in ('member', 'admin', 'public')
    and e.event_type is not null
    and char_length(e.event_type) between 1 and 64
    and char_length(coalesce(e.dimension_key, '')) <= 32
    and char_length(coalesce(e.dimension_value, '')) <= 64
  group by
    coalesce(e.day, (timezone('utc', now()))::date),
    e.scope,
    e.actor_role,
    e.event_type,
    coalesce(e.dimension_key, ''),
    coalesce(e.dimension_value, '')
  on conflict (day, scope, actor_role, event_type, dimension_key, dimension_value)
  do update set count = public.usage_daily_stats.count + excluded.count;
$$;

revoke all on function public.increment_usage_stats(jsonb) from public, anon, authenticated;
grant execute on function public.increment_usage_stats(jsonb) to service_role;
