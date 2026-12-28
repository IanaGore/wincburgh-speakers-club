-- Member self-registration with admin approval workflow.
-- Adds approval_status, registration_note, and registered_at to public.profiles.
-- Existing members default to 'approved' so current accounts are unaffected.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('pending', 'approved')),
  ADD COLUMN IF NOT EXISTS registration_note text,
  ADD COLUMN IF NOT EXISTS registered_at timestamptz;

CREATE INDEX IF NOT EXISTS profiles_pending_approval_idx
  ON public.profiles (approval_status)
  WHERE approval_status = 'pending';
