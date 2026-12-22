-- Random Role Picker with Volunteer Immunity & Member Unavailability

-- 1. Track how each meeting assignment was filled so volunteers earn longer immunity
alter table public.meeting_assignments
  add column if not exists assignment_source text not null default 'volunteer';

alter table public.meeting_assignments
  drop constraint if exists meeting_assignments_assignment_source_check;

alter table public.meeting_assignments
  add constraint meeting_assignments_assignment_source_check
  check (assignment_source in ('volunteer', 'admin', 'random'));

-- 2. Club-wide defaults for immunity, random cooldown, and newcomer protection
alter table public.site_settings
  add column if not exists role_picker_volunteer_immunity_sessions integer not null default 2,
  add column if not exists role_picker_random_cooldown_sessions integer not null default 1,
  add column if not exists role_picker_newcomer_min_speeches integer not null default 2;

alter table public.site_settings
  drop constraint if exists site_settings_role_picker_volunteer_immunity_check,
  drop constraint if exists site_settings_role_picker_random_cooldown_check,
  drop constraint if exists site_settings_role_picker_newcomer_min_speeches_check;

alter table public.site_settings
  add constraint site_settings_role_picker_volunteer_immunity_check
    check (role_picker_volunteer_immunity_sessions between 0 and 10),
  add constraint site_settings_role_picker_random_cooldown_check
    check (role_picker_random_cooldown_sessions between 0 and 5),
  add constraint site_settings_role_picker_newcomer_min_speeches_check
    check (role_picker_newcomer_min_speeches between 0 and 10);

-- 3. Advance unavailability table (kept separate from post-meeting meeting_attendance)
create table if not exists public.meeting_unavailability (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (meeting_id, member_id)
);

create index if not exists idx_meeting_unavailability_member
  on public.meeting_unavailability (member_id);

alter table public.meeting_unavailability enable row level security;

drop policy if exists "Members and admins can view unavailability" on public.meeting_unavailability;
create policy "Members and admins can view unavailability"
  on public.meeting_unavailability for select
  to authenticated
  using (auth.uid() = member_id or coalesce(public.is_admin(), false));

drop policy if exists "Members and admins can mark unavailability" on public.meeting_unavailability;
create policy "Members and admins can mark unavailability"
  on public.meeting_unavailability for insert
  to authenticated
  with check (auth.uid() = member_id or coalesce(public.is_admin(), false));

drop policy if exists "Members and admins can remove unavailability" on public.meeting_unavailability;
create policy "Members and admins can remove unavailability"
  on public.meeting_unavailability for delete
  to authenticated
  using (auth.uid() = member_id or coalesce(public.is_admin(), false));

grant select, insert, delete on public.meeting_unavailability to authenticated;
