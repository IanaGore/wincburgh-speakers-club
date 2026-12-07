-- Fix PostgreSQL RLS infinite recursion (42P17) on public.speeches UPDATE.
-- Previously, "members update own speech metadata" and "evaluators update feedback_notes"
-- queried public.speeches inside their own WITH CHECK clauses, which PostgreSQL rejects
-- at rewrite time for all authenticated users (including admins).
-- Replace those subqueries with simple non-recursive UPDATE policies plus a BEFORE UPDATE
-- trigger that enforces column-level speaker vs. evaluator immutability using OLD/NEW.

drop policy if exists "members update own speech metadata" on public.speeches;
drop policy if exists "evaluators update feedback_notes" on public.speeches;
drop policy if exists "admins manage all speeches" on public.speeches;

create policy "members update own speech metadata"
  on public.speeches for update
  using (auth.uid() = member_id)
  with check (
    auth.uid() = member_id
    and (evaluator_id is null or evaluator_id <> auth.uid())
  );

create policy "evaluators update feedback_notes"
  on public.speeches for update
  using (auth.uid() = evaluator_id)
  with check (auth.uid() = evaluator_id);

create policy "admins manage all speeches"
  on public.speeches for all
  using (coalesce(public.is_admin(), false))
  with check (coalesce(public.is_admin(), false));

create or replace function public.enforce_speech_update_permissions()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Allow migrations, service_role, SECURITY DEFINER triggers (e.g. paired evaluator sync), and club admins
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or coalesce(public.is_admin(), false) then
    return new;
  end if;

  -- Speaker updating their own speech metadata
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

    if (old.evaluated_at is not null or old.feedback_notes is not null)
       and new.evaluator_id is distinct from old.evaluator_id then
      raise exception 'Evaluator cannot be changed after feedback has been submitted' using errcode = '42501';
    end if;

    return new;
  end if;

  -- Assigned evaluator updating evaluation fields & status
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
       or new.chair_intro is distinct from old.chair_intro then
      raise exception 'Evaluators can only update evaluation fields' using errcode = '42501';
    end if;

    return new;
  end if;

  raise exception 'Not authorized to update this speech' using errcode = '42501';
end;
$$;

drop trigger if exists trg_enforce_speech_update_permissions on public.speeches;
create trigger trg_enforce_speech_update_permissions
  before update on public.speeches
  for each row
  execute function public.enforce_speech_update_permissions();
