-- Add persistent running order (sort_order) to meeting_assignments
-- and smartly backfill existing meetings in clean club running order.

ALTER TABLE public.meeting_assignments
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS meeting_assignments_meeting_sort_idx
  ON public.meeting_assignments (meeting_id, sort_order);

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY meeting_id
      ORDER BY
        CASE
          WHEN lower(trim(role_name)) = 'chairperson' THEN 0
          WHEN lower(trim(role_name)) = 'timekeeper' THEN 1
          WHEN trim(role_name) ~* '^(speech|speaker|evaluator)(\s+\d+)?$' THEN 2
          WHEN lower(trim(role_name)) = 'topics chair'
            OR lower(trim(role_name)) LIKE 'table topics%' THEN 3
          WHEN lower(trim(role_name)) = 'general evaluator' THEN 4
          ELSE 5
        END ASC,
        -- Within Speech/Evaluator bucket: pair by slot number, Speech before Evaluator
        CASE
          WHEN trim(role_name) ~* '^(speech|speaker|evaluator)(\s+\d+)?$'
            THEN coalesce((regexp_match(trim(role_name), '(\d+)$'))[1]::int, 999)
          ELSE 0
        END ASC,
        CASE
          WHEN trim(role_name) ~* '^(speech|speaker)(\s+\d+)?$' THEN 0
          WHEN trim(role_name) ~* '^evaluator(\s+\d+)?$' THEN 1
          ELSE 0
        END ASC,
        -- Custom roles: natural sort by base name then numeric suffix
        lower(trim(regexp_replace(trim(role_name), '\s*\d+$', ''))) ASC,
        coalesce((regexp_match(trim(role_name), '(\d+)$'))[1]::int, 0) ASC,
        lower(trim(role_name)) ASC,
        id ASC
    ) - 1 AS new_sort_order
  FROM public.meeting_assignments
)
UPDATE public.meeting_assignments ma
SET sort_order = ranked.new_sort_order
FROM ranked
WHERE ma.id = ranked.id;
