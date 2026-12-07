-- Unified Speech Tracker (Phases 1 + 2 combined)
-- 1. Expands public.speeches into the single canonical speech record linked to meeting_assignments
-- 2. Backfills existing meeting_assignments speech slots into public.speeches
-- 3. Adds speaker-only public.speech_private_notes (RLS-locked to member_id only)
-- 4. Adds public.speech_audience_notes (club member mini-feedback slips)
-- 5. Fixes public.speeches RLS policies (NULL-safe evaluator checks, club-visible reads, admin writes)
-- 6. Syncs paired Evaluator N assignments onto linked speeches automatically

-- ── 1. Expand public.speeches ─────────────────────────────────────────────────
alter table public.speeches
  add column if not exists meeting_assignment_id uuid references public.meeting_assignments(id) on delete set null,
  add column if not exists status text not null default 'delivered',
  add column if not exists target_length text,
  add column if not exists actual_length text,
  add column if not exists chair_intro text,
  add column if not exists evaluation_strengths text,
  add column if not exists evaluation_improvements text,
  add column if not exists evaluation_next_focus text,
  add column if not exists evaluation_outcome text,
  add column if not exists evaluated_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table public.speeches
    add constraint speeches_status_check
    check (status in ('planned', 'delivered', 'passed', 'retry'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.speeches
    add constraint speeches_evaluation_outcome_check
    check (evaluation_outcome is null or evaluation_outcome in ('passed', 'retry'));
exception when duplicate_object then null; end $$;

create unique index if not exists speeches_meeting_assignment_id_uidx
  on public.speeches(meeting_assignment_id)
  where meeting_assignment_id is not null;

create index if not exists speeches_speech_date_idx
  on public.speeches(speech_date desc nulls last);

-- Mark any existing future-dated unevaluated manual speeches as planned
update public.speeches
set status = 'planned'
where speech_date is not null
  and speech_date > current_date
  and status = 'delivered'
  and evaluated_at is null
  and feedback_notes is null;

-- ── 2. Backfill existing session speeches from meeting_assignments ────────────
insert into public.speeches (
  member_id,
  evaluator_id,
  meeting_id,
  meeting_assignment_id,
  title,
  pathway,
  target_length,
  speech_date,
  status
)
select
  ma.member_id,
  eval_match.member_id as evaluator_id,
  ma.meeting_id,
  ma.id as meeting_assignment_id,
  coalesce(nullif(trim(ma.speech_title), ''), 'Untitled Speech') as title,
  upper(nullif(trim(ma.speech_level), '')) as pathway,
  nullif(trim(ma.speech_length), '') as target_length,
  m.meeting_date as speech_date,
  case
    when m.meeting_date > current_date then 'planned'
    else 'delivered'
  end as status
from public.meeting_assignments ma
join public.meetings m on m.id = ma.meeting_id
left join lateral (
  select e.member_id
  from public.meeting_assignments e
  where e.meeting_id = ma.meeting_id
    and e.role_name like 'Evaluator%'
    and e.member_id is not null
    and e.member_id <> ma.member_id
    and substring(e.role_name from '([0-9]+)$') is not null
    and substring(e.role_name from '([0-9]+)$') = substring(ma.role_name from '([0-9]+)$')
  limit 1
) eval_match on true
where ma.member_id is not null
  and (ma.role_name like 'Speech%' or ma.role_name like 'Speaker%')
on conflict (meeting_assignment_id) where meeting_assignment_id is not null do nothing;

-- ── 2b. Backfill titled/dated pre-portal milestones from speech_pathway_progress
insert into public.speeches (
  member_id,
  title,
  pathway,
  speech_date,
  status
)
select
  p.member_id,
  coalesce(nullif(trim(p.speech_title), ''), upper(trim(p.pathway_code)) || ' Speech') as title,
  upper(trim(p.pathway_code)) as pathway,
  p.completed_at as speech_date,
  case
    when upper(trim(p.pathway_code)) like 'A%' then 'passed'
    else 'delivered'
  end as status
from public.speech_pathway_progress p
where p.completed = true
  and (
    nullif(trim(p.speech_title), '') is not null
    or p.completed_at is not null
  )
  and not exists (
    select 1
    from public.speeches s
    where s.member_id = p.member_id
      and upper(trim(coalesce(s.pathway, ''))) = upper(trim(p.pathway_code))
  );

-- ── 3. Speaker-only private prep & reflection notes ───────────────────────────
create table if not exists public.speech_private_notes (
  speech_id        uuid primary key references public.speeches(id) on delete cascade,
  member_id        uuid not null references public.profiles(id) on delete cascade,
  focus_goal       text,
  prep_notes       text,
  reflection_notes text,
  updated_at       timestamptz not null default now()
);

create index if not exists speech_private_notes_member_id_idx
  on public.speech_private_notes(member_id);

alter table public.speech_private_notes enable row level security;

-- Strictly speaker-only: evaluators, other members, and admins cannot read or write
drop policy if exists "speakers read own private notes" on public.speech_private_notes;
create policy "speakers read own private notes"
  on public.speech_private_notes for select
  using (auth.uid() = member_id);

drop policy if exists "speakers insert own private notes" on public.speech_private_notes;
create policy "speakers insert own private notes"
  on public.speech_private_notes for insert
  with check (
    auth.uid() = member_id
    and exists (
      select 1 from public.speeches s
      where s.id = speech_id
        and s.member_id = auth.uid()
    )
  );

drop policy if exists "speakers update own private notes" on public.speech_private_notes;
create policy "speakers update own private notes"
  on public.speech_private_notes for update
  using (auth.uid() = member_id)
  with check (
    auth.uid() = member_id
    and exists (
      select 1 from public.speeches s
      where s.id = speech_id
        and s.member_id = auth.uid()
    )
  );

drop policy if exists "speakers delete own private notes" on public.speech_private_notes;
create policy "speakers delete own private notes"
  on public.speech_private_notes for delete
  using (auth.uid() = member_id);

grant select, insert, update, delete on public.speech_private_notes to authenticated;

-- ── 4. Audience mini-feedback slips ───────────────────────────────────────────
create table if not exists public.speech_audience_notes (
  id           uuid primary key default gen_random_uuid(),
  speech_id    uuid not null references public.speeches(id) on delete cascade,
  author_id    uuid not null references public.profiles(id) on delete cascade,
  note         text not null check (char_length(trim(note)) > 0 and char_length(note) <= 500),
  is_anonymous boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists speech_audience_notes_speech_id_idx
  on public.speech_audience_notes(speech_id);

create index if not exists speech_audience_notes_author_id_idx
  on public.speech_audience_notes(author_id);

alter table public.speech_audience_notes enable row level security;

drop policy if exists "authenticated members read audience notes" on public.speech_audience_notes;
create policy "authenticated members read audience notes"
  on public.speech_audience_notes for select
  using (auth.uid() is not null);

drop policy if exists "members add audience notes to others speeches" on public.speech_audience_notes;
create policy "members add audience notes to others speeches"
  on public.speech_audience_notes for insert
  with check (
    auth.uid() = author_id
    and exists (
      select 1 from public.speeches s
      where s.id = speech_id
        and s.member_id <> auth.uid()
    )
  );

drop policy if exists "authors and admins delete audience notes" on public.speech_audience_notes;
create policy "authors and admins delete audience notes"
  on public.speech_audience_notes for delete
  using (
    auth.uid() = author_id
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_admin = true
    )
  );

grant select, insert, delete on public.speech_audience_notes to authenticated;

-- ── 5. Fix and tighten public.speeches RLS policies ───────────────────────────
drop policy if exists "members read own speeches" on public.speeches;
drop policy if exists "admins read all speeches" on public.speeches;
drop policy if exists "authenticated members read club speeches" on public.speeches;
drop policy if exists "members insert own speeches" on public.speeches;
drop policy if exists "members delete own speeches" on public.speeches;
drop policy if exists "members and evaluators update speeches" on public.speeches;
drop policy if exists "members update own speech metadata" on public.speeches;
drop policy if exists "evaluators update feedback_notes" on public.speeches;
drop policy if exists "admins manage all speeches" on public.speeches;

-- Club-visible reads for authenticated members (never anon)
create policy "authenticated members read club speeches"
  on public.speeches for select
  using (auth.uid() is not null);

-- Members can insert their own speeches (cannot self-evaluate)
create policy "members insert own speeches"
  on public.speeches for insert
  with check (
    auth.uid() = member_id
    and (evaluator_id is null or evaluator_id <> auth.uid())
  );

-- Members can delete their own speeches
create policy "members delete own speeches"
  on public.speeches for delete
  using (auth.uid() = member_id);

-- Members update their own speech metadata (NULL-safe evaluator checks, protects evaluator feedback)
create policy "members update own speech metadata"
  on public.speeches for update
  using (auth.uid() = member_id)
  with check (
    auth.uid() = member_id
    and member_id = (select s2.member_id from public.speeches s2 where s2.id = speeches.id)
    and (evaluator_id is null or evaluator_id <> auth.uid())
    and feedback_notes is not distinct from (select s2.feedback_notes from public.speeches s2 where s2.id = speeches.id)
    and evaluation_strengths is not distinct from (select s2.evaluation_strengths from public.speeches s2 where s2.id = speeches.id)
    and evaluation_improvements is not distinct from (select s2.evaluation_improvements from public.speeches s2 where s2.id = speeches.id)
    and evaluation_next_focus is not distinct from (select s2.evaluation_next_focus from public.speeches s2 where s2.id = speeches.id)
    and evaluation_outcome is not distinct from (select s2.evaluation_outcome from public.speeches s2 where s2.id = speeches.id)
    and evaluated_at is not distinct from (select s2.evaluated_at from public.speeches s2 where s2.id = speeches.id)
    and (
      (
        (select s2.evaluated_at from public.speeches s2 where s2.id = speeches.id) is null
        and (select s2.feedback_notes from public.speeches s2 where s2.id = speeches.id) is null
      )
      or evaluator_id is not distinct from (select s2.evaluator_id from public.speeches s2 where s2.id = speeches.id)
    )
  );

-- Evaluators update only evaluation columns + status on speeches assigned to them
create policy "evaluators update feedback_notes"
  on public.speeches for update
  using (auth.uid() = evaluator_id)
  with check (
    auth.uid() = evaluator_id
    and member_id = (select s2.member_id from public.speeches s2 where s2.id = speeches.id)
    and evaluator_id is not distinct from (select s2.evaluator_id from public.speeches s2 where s2.id = speeches.id)
    and meeting_id is not distinct from (select s2.meeting_id from public.speeches s2 where s2.id = speeches.id)
    and meeting_assignment_id is not distinct from (select s2.meeting_assignment_id from public.speeches s2 where s2.id = speeches.id)
    and title = (select s2.title from public.speeches s2 where s2.id = speeches.id)
    and pathway is not distinct from (select s2.pathway from public.speeches s2 where s2.id = speeches.id)
    and project is not distinct from (select s2.project from public.speeches s2 where s2.id = speeches.id)
    and speech_date is not distinct from (select s2.speech_date from public.speeches s2 where s2.id = speeches.id)
    and target_length is not distinct from (select s2.target_length from public.speeches s2 where s2.id = speeches.id)
    and actual_length is not distinct from (select s2.actual_length from public.speeches s2 where s2.id = speeches.id)
    and chair_intro is not distinct from (select s2.chair_intro from public.speeches s2 where s2.id = speeches.id)
  );

-- Admins can manage all speeches (needed for admin role assignment / reassignment)
create policy "admins manage all speeches"
  on public.speeches for all
  using (
    exists (
      select 1 from public.profiles
      where profiles.id = auth.uid()
        and profiles.is_admin = true
    )
  )
  with check (
    exists (
      select 1 from public.profiles
      where profiles.id = auth.uid()
        and profiles.is_admin = true
    )
  );

-- ── 6. Auto-sync paired Evaluator N changes onto linked speeches ──────────────
create or replace function public.sync_paired_evaluator_to_speech()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_num text;
  paired_speech_assignment_id uuid;
begin
  if new.role_name is null or new.role_name not like 'Evaluator%' then
    return new;
  end if;

  role_num := substring(new.role_name from '([0-9]+)$');
  if role_num is null then
    return new;
  end if;

  select ma.id
    into paired_speech_assignment_id
  from public.meeting_assignments ma
  where ma.meeting_id = new.meeting_id
    and (ma.role_name like 'Speech%' or ma.role_name like 'Speaker%')
    and substring(ma.role_name from '([0-9]+)$') = role_num
  limit 1;

  if paired_speech_assignment_id is null then
    return new;
  end if;

  update public.speeches s
  set evaluator_id = case
        when new.member_id is not null and new.member_id <> s.member_id then new.member_id
        else null
      end,
      updated_at = now()
  where s.meeting_assignment_id = paired_speech_assignment_id
    and s.evaluated_at is null
    and s.feedback_notes is null
    and s.evaluation_strengths is null
    and s.evaluation_improvements is null;

  return new;
end;
$$;

drop trigger if exists trg_sync_paired_evaluator_to_speech on public.meeting_assignments;
create trigger trg_sync_paired_evaluator_to_speech
  after insert or update of member_id, role_name
  on public.meeting_assignments
  for each row
  execute function public.sync_paired_evaluator_to_speech();
