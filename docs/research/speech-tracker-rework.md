# Speech Tracker Rework — Research & Design Notes

**Date:** 2026-12-07  
**Scope:** Member Speech Tracker (`/member/speeches`), related session/profile/dashboard surfaces, ASC curriculum alignment, and comparative speaking-club platform patterns.

---

## 1. Current Codebase Audit

### 1.1 Split-Brain Data Model
Speech data is currently split across three disconnected tables with no foreign-key link between session slots and tracked speeches:

| Surface / Purpose | Table(s) Used | Code Reference |
|---|---|---|
| Upcoming & past session speeches | `meeting_assignments` (`speech_title`, `speech_level`, `speech_length`) | [speeches/page.tsx](../../src/app/member/speeches/page.tsx#L27-L33), [20260502160000_update_assignments.sql](../../supabase/migrations/20260502160000_update_assignments.sql#L2-L5) |
| Manually logged / historical speeches & feedback | `speeches` (`title`, `pathway`, `project`, `feedback_notes`, `speech_date`, `meeting_id`, `evaluator_id`) | [speeches/page.tsx](../../src/app/member/speeches/page.tsx#L42-L52), [20260514000000_create_speeches.sql](../../supabase/migrations/20260514000000_create_speeches.sql#L1-L11), [20260615000000_speech_date.sql](../../supabase/migrations/20260615000000_speech_date.sql#L4-L5) |
| ASC `F1–A5` milestone checklist | `speech_pathway_progress` (`unique (member_id, pathway_code)`) | [speeches/page.tsx](../../src/app/member/speeches/page.tsx#L54-L57), [20260619000000_speech_pathway_progress.sql](../../supabase/migrations/20260619000000_speech_pathway_progress.sql#L1-L9) |

**Resulting inconsistencies across the portal:**
- **Member Dashboard ([dashboard/page.tsx](../../src/app/member/dashboard/page.tsx)):**
  - `My Progress` counts only rows in `speeches` (ignoring session speeches in `meeting_assignments`) ([lines 108–117](../../src/app/member/dashboard/page.tsx#L108-L117)).
  - `Evals` and `Roles` stats are hardcoded `—` placeholders ([lines 237–244](../../src/app/member/dashboard/page.tsx#L237-L244)).
  - `Latest Feedback` still displays a `"Coming soon"` placeholder ([lines 257–265](../../src/app/member/dashboard/page.tsx#L257-L265)).
- **Member Profile ([profile/page.tsx](../../src/app/member/profile/page.tsx#L29-L36) & [profile/[id]/page.tsx](../../src/app/member/profile/%5Bid%5D/page.tsx#L28-L35)):**
  - `Education Track` queries only `meeting_assignments` (`.not('speech_level', 'is', null)`), omitting all entries logged in `speeches`.

### 1.2 Missing Editing Capabilities & Hidden RLS Bug
- **No edit UI or update action for manual speeches:** [speeches/page.tsx](../../src/app/member/speeches/page.tsx#L130-L158) renders only `DeleteSpeechButton` on manually logged speeches; [speeches/actions.ts](../../src/app/member/speeches/actions.ts) has `logSpeech` and `deleteSpeech` but no `updateSpeech` action.
- **Session speeches freeze after the meeting:** [dashboard/page.tsx](../../src/app/member/dashboard/page.tsx#L58-L59) allows editing via `EditSpeechForm` only for upcoming meetings (`meeting_date >= today`). Once a meeting is in the past, it disappears from the dashboard and becomes read-only on `/member/speeches` ([speeches/page.tsx](../../src/app/member/speeches/page.tsx#L77-L95)).
- **Untitled booked speech slots vanish from the tracker:** The query filters `.not('speech_title', 'is', null)` and `.like('role_name', 'Speech%')` ([speeches/page.tsx](../../src/app/member/speeches/page.tsx#L30-L32)), hiding slots claimed without a title or named `Speaker ...`.
- **Completed pathway milestones cannot be edited:** [PathwayTracker.tsx](../../src/app/member/speeches/PathwayTracker.tsx#L53-L67) only offers `Undo` once marked done (and `unmarkPathwayComplete` leaves stale `speech_title` values in place: [actions.ts](../../src/app/member/speeches/actions.ts#L117-L121)).
- **Critical RLS `NULL` bug in `speeches` update policy:** In [20260514010000_fix_speeches_rls.sql](../../supabase/migrations/20260514010000_fix_speeches_rls.sql#L9-L16):
  ```sql
  and evaluator_id = (select evaluator_id from speeches s2 where s2.id = speeches.id)
  ```
  In PostgreSQL, `NULL = NULL` evaluates to `NULL` (false). Consequently, **any member update to a speech without an evaluator fails RLS**, and members cannot assign or change an evaluator after logging. In addition, the member policy does not prevent overwriting `feedback_notes`, and the evaluator policy ([lines 20–31](../../supabase/migrations/20260514010000_fix_speeches_rls.sql#L20-L31)) does not guard `speech_date` or `meeting_id`.

### 1.3 ASC Curriculum vs. Form & Sync Mismatches
- **Toastmasters terminology on an ASC form:** [pathways.ts](../../src/lib/pathways.ts#L1-L19) defines the club's ASC codes (`F1`–`F5` Foundation, `A1`–`A5` Advanced), yet the manual logging form still renders free-text inputs with Toastmasters placeholders (`"e.g. Dynamic Leadership"` and `"e.g. Ice Breaker"`: [speeches/page.tsx](../../src/app/member/speeches/page.tsx#L233-L239)). Typing a pathway name instead of a code skips automatic `speech_pathway_progress` matching ([actions.ts](../../src/app/member/speeches/actions.ts#L39-L48)).
- **Premature completion on upcoming speeches:** `updateSpeechDetails` ([dashboard/actions.ts](../../src/app/member/dashboard/actions.ts#L88-L97)) marks a pathway level `completed: true` immediately when editing an upcoming speech before it is delivered, and `ignoreDuplicates: true` prevents title/date edits from syncing back.
- **Session evaluations have no feedback loop:** [assignments.ts](../../src/lib/assignments.ts#L6-L20) pairs `Speech N` with `Evaluator N`, yet session evaluators see only a static role name and date on `/member/speeches` ([lines 108–115](../../src/app/member/speeches/page.tsx#L108-L115)) with no link to the speaker or feedback form.
- **Legacy styling mixed inside light cards:** [FeedbackForm.tsx](../../src/app/member/speeches/FeedbackForm.tsx#L21-L46) and [speeches.css](../../src/app/member/speeches/speeches.css#L108-L130) mix dark inline/hardcoded styles inside light `.wsc-card` containers (which use `--paper` / `--ink` tokens per [design-system.md](../design-system.md)).

---

## 2. ASC Framework & Winchburgh Club Workflow

Derived from Winchburgh's internal role briefs (`role-splits/`) and published Association of Speakers Clubs (ASC) guidance:

### 2.1 Winchburgh Meeting & Role Mechanics (`role-splits/`)
- **Chair ([01-Chair.pdf](../../role-splits/01-Chair.pdf)):** Checks in with speakers/evaluators on arrival for titles and timings; introduces each speaker with **speech title, F or A level, aim of that speech, estimated timing, and who is evaluating**; asks for timings after each speech; invites the **Education Director** near closing to confirm the next meeting date and programme.
- **Timekeeper ([02-Timekeeper.pdf](../../role-splits/02-Timekeeper.pdf)):** Runs coloured timing lights for the 30-second warm-up, **speeches (timings asked for)**, evaluations, **topics (timings asked for)**, and general evaluation; reports actual times to Chair / Topics Chair.
- **Evaluator ([03-Evaluator.pdf](../../role-splits/03-Evaluator.pdf)):**
  - Uses **E.E.C. (Evaluate, Effect, Continue or Change)** and balances **Analysis** (core message engagement, audience awareness, what went well & why, impact) with **Advice** (strengths to keep, **2–3 specific improvements** with examples of what "better" looks like, next-level code and focus criteria).
  - Crucial progression rule documented in Winchburgh's brief:
    > *"Everyone undertaking F (Foundation) speeches shall/will progress after their speech."*  
    > *"Anyone undertaking an A (ASC – Certificate of Achievement) speech can be passed or told to try again."*
- **Topics Chair ([04-Topics-Chair.pdf](../../role-splits/04-Topics-Chair.pdf)):** Prioritises members who haven't yet had a role or spoken that evening, sets 2 or 3 minute limits, and calls for timings.
- **General Evaluator ([05-General-Evaluator.pdf](../../role-splits/05-General-Evaluator.pdf)):** Summarises the night and advises un-evaluated roles (Chair, Evaluators, Topics Chair / topic speakers), adjusting evaluations if misinterpretation occurred.

### 2.2 Full ASC Progression Structure
From ASC programme documentation (`the-asc.org.uk`, `cpduk.co.uk`, `winchburghspeakersclub.org.uk`):
1. **Foundation Certificate of Achievement (`F1–F5`):** Core delivery mechanics (first speech, speech construction, speaking with conviction, body language/gestures, vocal impact). Progresses on delivery.
2. **ASC Certificate of Achievement (`A1–A5`):** Stylistic and audience craft (creative language/word pictures, storytelling, humour, audience rapport, showpiece speech). Evaluated for pass or retry.
3. **Diploma in Public Speaking (`D` assignments, 5 speeches after Certificates):** 3 mandatory (*Impromptu Speech*, *Speaking to a non-ASC Audience*, *Using Presentation Aids*) + 2 optional (*Giving a Lecture*, *Making a Business Presentation*, *Speeches for Occasions*, *Prepared Speaking Without Notes*).
4. **Certificate in Applied Public Speaking (6 speeches):** Purpose (*Inform*, *Persuade*, *Entertain*, or *Pay Tribute*), measurable speaker objective, confirmed by audience vote/show of hands.
5. **CPD Accreditation & Record of Achievement:** ASC is a registered CPD provider; members track completed speeches, dates, and evaluator sign-offs toward certificate applications submitted by the club Education Director.

---

## 3. Comparative Setups & Ideas to Incorporate

| Reference Platform / Setup | What Works Well Elsewhere | Gaps / Pain Points to Avoid | Concrete Fit for Winchburgh Portal |
|---|---|---|---|
| **easy-Speak** (UK/Europe speaking clubs) | Unified **speech + role history matrix**; mentor-mentee pairing for new speakers; "days since last speech" / fair role distribution visibility; automated email reminders for upcoming roles. | Overwhelming, dated UI; steep learning curve for new members just wanting to log a speech or claim a slot. | Combine meeting roles + speeches into a single member timeline; highlight open/upcoming paired roles (`Speech N` ↔ `Evaluator N`); surface role counts on `/member/dashboard`; leverage existing Resend infra ([admin/communications](../../src/app/admin/communications)) for future reminders and Education Director views. |
| **FreeToastHost / WP4Toastmasters / DialogLoop** | **Speaker Introduction Sheet** auto-fed to the Chair (title, aim, level, estimated timing, short bio); **project-aligned digital evaluation forms** replacing separate PDFs; mobile-first night-of note entry; optional **audience mini-feedback slips** routed privately to the speaker. | FTH splits club logs from the external education tracker; evaluation forms are often static PDFs or emails not attached to the speaker's history. | Add an optional **"Speech Aim / Intro Note"** field on speeches (pulled into Chair/Admin summary & `Copy Programme`); render the **ASC level criteria + E.E.C. prompts** directly inside the session Evaluator form; store feedback in one place tied to the speech card. |
| **Coaching Apps (Yoodli, Orai, Speeko)** | **Single-focus goal** per speech (e.g. *"eliminate filler pauses"* or *"no lectern notes"*) rather than grading 20 metrics at once; structured **post-speech self-reflection**; visual trend continuity between attempts. | Heavy AI/audio transcription overhead; solo practice feels disconnected from real live-audience feedback. | Add a collapsible **Private Prep & Reflection** drawer on every speech (focus goal, rehearsal notes, actual time vs. target, self-reflection) kept strictly private to the speaker via RLS. |
| **ASC Club / Mentor Practice** | Guided **F1–F3 mentor onboarding**; clear **Pass / Try again** distinction for A-level speeches; formal **Record of Achievement / CPD log** for certificate applications. | Paper Records of Achievement get lost; Education Directors chase members manually to verify dates and titles for ASC certificates. | Support multi-attempt A-level evaluations (Pass / Try again); printable **Record of Achievement** view on `/member/speeches`; optional Admin **Education Overview** for the Education Director (`Club Positions` already includes `Education Director` in [admin/members/page.tsx](../../src/app/admin/members/page.tsx#L15)). |

---

## 4. Recommended Phased Roadmap

### Combined Phase 1 + Phase 2 (Target Unified Rework)
Rather than patching editing in Phase 1 and immediately refactoring data structures for Phase 2, combine them into one cohesive architecture:
1. **Unify the Data Model (`speeches` as single source of truth):**
   - Link `speeches.meeting_assignment_id` to `meeting_assignments.id` (with `on delete set null`) and backfill existing `meeting_assignments` speech records so session speeches, historical speeches, and future planned speeches share one timeline and lifecycle (`planned` → `delivered` / `passed` / `retry`).
   - Keep `meeting_assignments` agenda columns (`speech_title`, `speech_level`, `speech_length`) synchronized so `CopyAgendaButton`, `Summary`, and `Admin` continue working seamlessly.
2. **Fix RLS & Permissions cleanly:**
   - Replace the broken `NULL = NULL` check on `speeches` updates (`is not distinct from`).
   - Enforce strict separation of write/read boundaries:
     - Speakers edit metadata, link/update evaluator (until feedback is submitted), and maintain **private prep/reflection notes** (stored in a speaker-only table or RLS-gated structure so evaluators and admins do not read private rehearsal notes).
     - Assigned evaluators (both manual and auto-paired session `Evaluator N`) write structured **E.E.C. feedback** (`strengths`, `improvements`, `next_focus`, optional `free_notes`, and A-level outcome where applicable).
3. **Full Inline Editing & ASC Curriculum Alignment:**
   - Edit title, date, ASC level (`F1–F5`, `A1–A5`, or custom/free choice), project/aim, estimated & actual duration, and evaluator across upcoming, past session, and manual speeches.
   - Replace Toastmasters placeholders with ASC definitions (`src/lib/pathways.ts`) + inline criteria hints for speakers and evaluators.
   - Only mark pathway progress complete once a speech is actually delivered (not when booking a future slot), and sync title/date edits cleanly.
4. **Live Cross-Portal Wiring & Design System Alignment:**
   - Wire live speech count, eval count, role count, and latest evaluator feedback into `/member/dashboard` (replacing `—` and `"Coming soon"`).
   - Unify `/member/profile` `Education Track` to read from the canonical speech record (keeping evaluator feedback and private prep notes strictly private).
   - Align `FeedbackForm.tsx` and `speeches.css` with [design-system.md](../design-system.md) tokens and mobile-first breakpoints.

### Phase 3 (Follow-on Enhancements)
- **Diploma (`D`) & Applied Speaking (`AP1–AP6`) tracks** (including audience objective + outcome confirmation).
- **Printable ASC Record of Achievement / CPD Log** for members.
- **Admin Education Overview** for the Education Director (certificate readiness, member speech cadence, mentor pairings).
- **Optional Audience Mini-Feedback Slips** and automated pre-meeting email reminders via Resend.
