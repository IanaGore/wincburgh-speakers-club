-- Speech Tracker Full ASC Rework, Uploads, & Speaker-Private Feedback
-- 1. Expand speech_pathway_progress CHECK constraint to all 23 ASC codes (F1-F5, A1-A5, DM1-DM3, DO1-DO4, AP1-AP6)
-- 2. Add Applied Public Speaking columns on public.speeches
-- 3. Isolate written evaluator feedback into speaker-private public.speech_evaluations (backfill + clear legacy prose columns)
-- 4. Tighten public.speech_audience_notes RLS (speaker + author + admin only) and add suggestion + speaker_seen_at
-- 5. Add public.mark_speech_feedback_seen(uuid) RPC
-- 6. Add public.speech_materials & public.speech_attachments + private storage bucket speech-attachments
-- 7. Add profiles.notify_speech_feedback preference

-- ── 1. Expand speech_pathway_progress pathway_code constraint ─────────────────
do $$ begin
  alter table public.speech_pathway_progress
    drop constraint if exists speech_pathway_progress_pathway_code_check;
  alter table public.speech_pathway_progress
    add constraint speech_pathway_progress_pathway_code_check
    check (pathway_code in (
      'F1','F2','F3','F4','F5',
      'A1','A2','A3','A4','A5',
      'DM1','DM2','DM3',
      'DO1','DO2','DO3','DO4',
      'AP1','AP2','AP3','AP4','AP5','AP6'
    ));
exception when duplicate_object then null; end $$;

-- ── 2. Expand public.speeches for Applied Public Speaking ─────────────────────
alter table public.speeches
  add column if not exists applied_purpose text,
  add column if not exists applied_objective text,
  add column if not exists applied_audience_confirmed text;

do $$ begin
  alter table public.speeches
    drop constraint if exists speeches_applied_purpose_check;
  alter table public.speeches
    add constraint speeches_applied_purpose_check
    check (applied_purpose is null or applied_purpose in ('inform', 'persuade', 'entertain', 'pay_tribute'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.speeches
    drop constraint if exists speeches_applied_objective_length_check;
  alter table public.speeches
    add constraint speeches_applied_objective_length_check
    check (applied_objective is null or char_length(applied_objective) <= 500);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.speeches
    drop constraint if exists speeches_applied_audience_confirmed_check;
  alter table public.speeches
    add constraint speeches_applied_audience_confirmed_check
    check (applied_audience_confirmed is null or applied_audience_confirmed in ('pending', 'confirmed', 'not_confirmed'));
exception when duplicate_object then null; end $$;

-- ── 3. Isolate written evaluator feedback in public.speech_evaluations ────────
create table if not exists public.speech_evaluations (
  speech_id        uuid primary key references public.speeches(id) on delete cascade,
  evaluator_id     uuid references public.profiles(id) on delete set null,
  strengths        text,
  improvements     text,
  next_focus       text,
  additional_notes text,
  outcome          text check (outcome is null or outcome in ('passed', 'retry')),
  evaluated_at     timestamptz not null default now(),
  speaker_seen_at  timestamptz,
  updated_at       timestamptz not null default now()
);

create index if not exists speech_evaluations_evaluator_id_idx
  on public.speech_evaluations(evaluator_id);

-- Backfill existing written evaluations from public.speeches
insert into public.speech_evaluations (
  speech_id,
  evaluator_id,
  strengths,
  improvements,
  next_focus,
  additional_notes,
  outcome,
  evaluated_at,
  speaker_seen_at,
  updated_at
)
select
  s.id,
  s.evaluator_id,
  nullif(trim(s.evaluation_strengths), ''),
  nullif(trim(s.evaluation_improvements), ''),
  nullif(trim(s.evaluation_next_focus), ''),
  case
    when s.feedback_notes is null then null
    when s.evaluation_strengths is not null and s.feedback_notes like 'Strengths (Continue):%' then null
    when s.evaluation_improvements is not null and s.feedback_notes like 'Improvements (Change):%' then null
    else nullif(trim(s.feedback_notes), '')
  end,
  s.evaluation_outcome,
  coalesce(s.evaluated_at, s.updated_at, now()),
  coalesce(s.evaluated_at, s.updated_at, now()),
  now()
from public.speeches s
where s.evaluated_at is not null
   or s.feedback_notes is not null
   or s.evaluation_strengths is not null
   or s.evaluation_improvements is not null
   or s.evaluation_next_focus is not null
on conflict (speech_id) do nothing;

-- Clear legacy prose columns on public.speeches so other club members can never read them via PostgREST
-- Temporarily disable trigger during migration backfill cleanup if present, using session check via postgres role
update public.speeches
set
  feedback_notes = null,
  evaluation_strengths = null,
  evaluation_improvements = null,
  evaluation_next_focus = null
where feedback_notes is not null
   or evaluation_strengths is not null
   or evaluation_improvements is not null
   or evaluation_next_focus is not null;

-- Keep speeches status, evaluation_outcome, and evaluated_at synced from speech_evaluations
create or replace function public.sync_speech_from_evaluation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.speeches
  set
    evaluated_at = new.evaluated_at,
    evaluation_outcome = new.outcome,
    status = case
      when new.outcome = 'passed' then 'passed'
      when new.outcome = 'retry' then 'retry'
      when status = 'planned' then 'delivered'
      when status in ('passed', 'retry') then 'delivered'
      else status
    end,
    updated_at = now()
  where id = new.speech_id;

  return new;
end;
$$;

drop trigger if exists trg_sync_speech_from_evaluation on public.speech_evaluations;
create trigger trg_sync_speech_from_evaluation
  after insert or update on public.speech_evaluations
  for each row
  execute function public.sync_speech_from_evaluation();

-- Update enforce_speech_update_permissions() to support Applied fields while protecting evaluation columns
create or replace function public.enforce_speech_update_permissions()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or coalesce(public.is_admin(), false) then
    return new;
  end if;

  -- Speaker updating their own speech metadata (including Applied fields)
  if auth.uid() = old.member_id then
    if new.member_id is distinct from old.member_id then
      raise exception 'Cannot change speech owner' using errcode = '42501';
    end if;

    if new.evaluator_id is not null and new.evaluator_id = old.member_id then
      raise exception 'Cannot assign yourself as evaluator' using errcode = '42501';
    end if;

    if new.feedback_notes is distinct from old.feedback_notes
       or new.evaluation_strengths is distinct from old.evaluation_strengths
       or new.evaluation_improvements is distinct from old.evaluation_improvements
       or new.evaluation_next_focus is distinct from old.evaluation_next_focus
       or new.evaluation_outcome is distinct from old.evaluation_outcome
       or new.evaluated_at is distinct from old.evaluated_at then
      raise exception 'Speakers cannot modify evaluation fields' using errcode = '42501';
    end if;

    if old.evaluated_at is not null
       and new.evaluator_id is distinct from old.evaluator_id then
      raise exception 'Evaluator cannot be changed after feedback has been submitted' using errcode = '42501';
    end if;

    return new;
  end if;

  -- Assigned evaluator may update applied_audience_confirmed only on speeches assigned to them
  if auth.uid() = old.evaluator_id then
    if new.member_id is distinct from old.member_id
       or new.evaluator_id is distinct from old.evaluator_id
       or new.meeting_id is distinct from old.meeting_id
       or new.meeting_assignment_id is distinct from old.meeting_assignment_id
       or new.title is distinct from old.title
       or new.pathway is distinct from old.pathway
       or new.project is distinct from old.project
       or new.speech_date is distinct from old.speech_date
       or new.target_length is distinct from old.target_length
       or new.actual_length is distinct from old.actual_length
       or new.chair_intro is distinct from old.chair_intro
       or new.applied_purpose is distinct from old.applied_purpose
       or new.applied_objective is distinct from old.applied_objective then
      raise exception 'Evaluators can only update evaluation fields' using errcode = '42501';
    end if;

    return new;
  end if;

  raise exception 'Not authorized to update this speech' using errcode = '42501';
end;
$$;

alter table public.speech_evaluations enable row level security;

drop policy if exists "speaker evaluator and admins read evaluations" on public.speech_evaluations;
create policy "speaker evaluator and admins read evaluations"
  on public.speech_evaluations for select
  using (
    auth.uid() = evaluator_id
    or exists (
      select 1 from public.speeches s
      where s.id = speech_id
        and s.member_id = auth.uid()
    )
    or coalesce(public.is_admin(), false)
  );

drop policy if exists "evaluators and admins insert evaluations" on public.speech_evaluations;
create policy "evaluators and admins insert evaluations"
  on public.speech_evaluations for insert
  with check (
    (
      auth.uid() = evaluator_id
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.evaluator_id = auth.uid()
          and s.member_id <> auth.uid()
      )
    )
    or coalesce(public.is_admin(), false)
  );

drop policy if exists "evaluators and admins update evaluations" on public.speech_evaluations;
create policy "evaluators and admins update evaluations"
  on public.speech_evaluations for update
  using (
    (
      auth.uid() = evaluator_id
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.evaluator_id = auth.uid()
          and s.member_id <> auth.uid()
      )
    )
    or coalesce(public.is_admin(), false)
  )
  with check (
    (
      auth.uid() = evaluator_id
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.evaluator_id = auth.uid()
          and s.member_id <> auth.uid()
      )
    )
    or coalesce(public.is_admin(), false)
  );

drop policy if exists "admins delete evaluations" on public.speech_evaluations;
create policy "admins delete evaluations"
  on public.speech_evaluations for delete
  using (coalesce(public.is_admin(), false));

grant select, insert, update, delete on public.speech_evaluations to authenticated;

-- ── 4. Tighten public.speech_audience_notes privacy & add suggestion ──────────
alter table public.speech_audience_notes
  add column if not exists suggestion text,
  add column if not exists speaker_seen_at timestamptz;

do $$ begin
  alter table public.speech_audience_notes
    drop constraint if exists speech_audience_notes_suggestion_check;
  alter table public.speech_audience_notes
    add constraint speech_audience_notes_suggestion_check
    check (suggestion is null or char_length(suggestion) <= 500);
exception when duplicate_object then null; end $$;

-- Mark pre-existing historical audience notes as already seen
update public.speech_audience_notes
set speaker_seen_at = created_at
where speaker_seen_at is null;

drop policy if exists "authenticated members read audience notes" on public.speech_audience_notes;
drop policy if exists "speaker author and admins read audience notes" on public.speech_audience_notes;
create policy "speaker author and admins read audience notes"
  on public.speech_audience_notes for select
  using (
    auth.uid() = author_id
    or exists (
      select 1 from public.speeches s
      where s.id = speech_id
        and s.member_id = auth.uid()
    )
    or coalesce(public.is_admin(), false)
  );

-- ── 5. RPC to mark feedback seen by the speaker ───────────────────────────────
create or replace function public.mark_speech_feedback_seen(p_speech_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  update public.speech_evaluations se
  set speaker_seen_at = now()
  from public.speeches s
  where se.speech_id = s.id
    and s.member_id = auth.uid()
    and se.speaker_seen_at is null
    and (p_speech_id is null or s.id = p_speech_id);

  update public.speech_audience_notes san
  set speaker_seen_at = now()
  from public.speeches s
  where san.speech_id = s.id
    and s.member_id = auth.uid()
    and san.speaker_seen_at is null
    and (p_speech_id is null or s.id = p_speech_id);
end;
$$;

grant execute on function public.mark_speech_feedback_seen(uuid) to authenticated;

-- ── 6. Speech Materials, Attachments & Private Storage Bucket ─────────────────
create table if not exists public.speech_materials (
  speech_id      uuid primary key references public.speeches(id) on delete cascade,
  member_id      uuid not null references public.profiles(id) on delete cascade,
  visibility     text not null default 'private' check (visibility in ('private', 'evaluator', 'club')),
  script_text    text check (script_text is null or char_length(script_text) <= 30000),
  external_url   text check (external_url is null or (char_length(external_url) <= 1000 and external_url ~ '^https://')),
  external_label text check (external_label is null or char_length(external_label) <= 120),
  updated_at     timestamptz not null default now()
);

create index if not exists speech_materials_member_id_idx
  on public.speech_materials(member_id);

alter table public.speech_materials enable row level security;

drop policy if exists "visibility-scoped read speech materials" on public.speech_materials;
create policy "visibility-scoped read speech materials"
  on public.speech_materials for select
  using (
    auth.uid() = member_id
    or coalesce(public.is_admin(), false)
    or (visibility = 'club' and auth.uid() is not null)
    or (
      visibility = 'evaluator'
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.evaluator_id = auth.uid()
      )
    )
  );

drop policy if exists "speakers insert own speech materials" on public.speech_materials;
create policy "speakers insert own speech materials"
  on public.speech_materials for insert
  with check (
    (
      auth.uid() = member_id
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.member_id = auth.uid()
      )
    )
    or coalesce(public.is_admin(), false)
  );

drop policy if exists "speakers update own speech materials" on public.speech_materials;
create policy "speakers update own speech materials"
  on public.speech_materials for update
  using (auth.uid() = member_id or coalesce(public.is_admin(), false))
  with check (
    (
      auth.uid() = member_id
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.member_id = auth.uid()
      )
    )
    or coalesce(public.is_admin(), false)
  );

drop policy if exists "speakers delete own speech materials" on public.speech_materials;
create policy "speakers delete own speech materials"
  on public.speech_materials for delete
  using (auth.uid() = member_id or coalesce(public.is_admin(), false));

grant select, insert, update, delete on public.speech_materials to authenticated;

create table if not exists public.speech_attachments (
  id           uuid primary key default gen_random_uuid(),
  speech_id    uuid not null references public.speeches(id) on delete cascade,
  member_id    uuid not null references public.profiles(id) on delete cascade,
  kind         text not null check (kind in ('speech_file', 'handwritten_eval')),
  storage_path text not null unique,
  file_name    text not null check (char_length(file_name) <= 255),
  mime_type    text not null,
  size_bytes   integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_at   timestamptz not null default now()
);

create index if not exists speech_attachments_speech_id_idx
  on public.speech_attachments(speech_id);

create index if not exists speech_attachments_member_id_idx
  on public.speech_attachments(member_id);

alter table public.speech_attachments enable row level security;

drop policy if exists "visibility-scoped read speech attachments" on public.speech_attachments;
create policy "visibility-scoped read speech attachments"
  on public.speech_attachments for select
  using (
    auth.uid() = member_id
    or coalesce(public.is_admin(), false)
    or (
      kind = 'speech_file'
      and exists (
        select 1 from public.speech_materials sm
        where sm.speech_id = speech_attachments.speech_id
          and (
            sm.visibility = 'club'
            or (
              sm.visibility = 'evaluator'
              and exists (
                select 1 from public.speeches s
                where s.id = speech_attachments.speech_id
                  and s.evaluator_id = auth.uid()
              )
            )
          )
      )
    )
  );

drop policy if exists "speakers insert own speech attachments" on public.speech_attachments;
create policy "speakers insert own speech attachments"
  on public.speech_attachments for insert
  with check (
    (
      auth.uid() = member_id
      and exists (
        select 1 from public.speeches s
        where s.id = speech_id
          and s.member_id = auth.uid()
      )
    )
    or coalesce(public.is_admin(), false)
  );

drop policy if exists "speakers delete own speech attachments" on public.speech_attachments;
create policy "speakers delete own speech attachments"
  on public.speech_attachments for delete
  using (auth.uid() = member_id or coalesce(public.is_admin(), false));

grant select, insert, delete on public.speech_attachments to authenticated;

-- Private storage bucket for scripts, slides, and handwritten evaluation slips
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'speech-attachments',
  'speech-attachments',
  false,
  10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owners read own speech attachment objects" on storage.objects;
create policy "owners read own speech attachment objects"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'speech-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "owners insert own speech attachment objects" on storage.objects;
create policy "owners insert own speech attachment objects"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'speech-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "owners delete own speech attachment objects" on storage.objects;
create policy "owners delete own speech attachment objects"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'speech-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ── 7. Feedback notification preference on profiles ───────────────────────────
alter table public.profiles
  add column if not exists notify_speech_feedback boolean not null default true;
