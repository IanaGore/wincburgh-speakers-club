# Speech Tracker Usability Walkthrough Report

**Date:** 2026-12-22  
**Branch:** `feat/speech-tracker-full-asc-and-uploads`  
**Viewports Tested:** Mobile `375×812` & Desktop `1280×800`  
**Test Environment:** Local production build (`next start -p 3100`) connected to the linked Supabase project using 4 disposable non-admin test accounts (completely cleaned up after testing).

---

## 1. Executive Summary

The reworked 4-tab Speech Tracker (`/member/speeches`) — covering **Foundation (`F1–F5`)**, **Certificate of Achievement (`A1–A5`)**, **Diploma in Public Speaking (`3 mandatory + 2 of 4 optional`)**, **Certificate in Applied Public Speaking (`AP1–AP6`)**, **General speeches**, optional direct-to-storage uploads with private-by-default controls, and speaker-private feedback — was walked through end-to-end across **4 distinct club member personas**.

- **Privacy & RLS Isolation:** **9 / 9 passed** (UI, signed download endpoint, cross-member profile page, and direct PostgREST queries as another authenticated user).
- **Horizontal Overflow:** **0 / 9 screens overflowed** on either `375px` mobile or `1280px` desktop.
- **Form Control Font Size (`>= 16px`):** **0 inputs below 16px** across all screens (prevents iOS auto-zoom).
- **Interactive Tap Targets (`>= 44px`):** Every Speech Tracker button, tab, pill, input, radio card, and disclosure summary met `>= 44px` height. Pre-existing `< 44px` links in the shared `PortalNav` header are noted below as out-of-scope follow-up items.
- **Non-Faro Console Errors:** **0**. (Local test `.env.local` points Grafana Faro at a placeholder app ID, causing expected CORS/network logs only in local runs.)

---

## 2. Persona Journeys & Screenshots

### Persona 1 — Margaret (Non-technical older member, Mobile `375×812`)
- Landed on `/member/dashboard`, saw live Foundation progress (`1/5`), unread feedback badge (`2 new feedback items →`), and David's latest private evaluation quote.
- Opened Speech Tracker (`?tab=progress`), clearly saw **"Your next speech: F1 — Public Speaking Cheat Sheet"** with plain-English aim and large `+ Add a Speech` and `New Feedback (2)` buttons.
- Opened the **Add a Speech** native `<dialog>` modal, logged `"Gardening Through the Seasons"` using **only the 3 upfront essential fields** (Title, Date, ASC Pathway/Level).
- On `?tab=speeches`, read David's evaluation and Priya's anonymous encouragement note (correctly masked as `Club Member`), expanded **Uploads & Slips**, uploaded a PNG photo of a handwritten evaluation slip (`handwritten-slip.png`) privately, and marked feedback as read.
- **Screenshots:**
  - [Dashboard (Mobile)](screenshots/01-margaret-dashboard-mobile.png)
  - [My Progress (Mobile)](screenshots/02-margaret-progress-mobile.png)
  - [Add a Speech Modal (Mobile)](screenshots/03-margaret-add-modal-mobile.png)
  - [My Speeches & Private Feedback (Mobile)](screenshots/04-margaret-speeches-mobile.png)
  - [Handwritten Slip Uploaded (Mobile)](screenshots/05-margaret-slip-uploaded-mobile.png)

### Persona 2 — Sam (Brand-new member preparing F1, Desktop `1280×800` & Mobile `375×812`)
- Expanded **"What to focus on"** on `F1` to read the plain-English aim and criteria without leaving the page.
- Added a planned `F1` speech (`"Why I Joined Winchburgh Speakers"`), expanded optional details, added a private practice goal, and attached a draft PDF (`draft-script.pdf`).
- Verified the default privacy setting **`Only me (private)`** is unmistakable on both the card summary and radio cards.
- **Screenshots:**
  - [F1 Focus Guide (Desktop)](screenshots/06-sam-f1-guide-desktop.png)
  - [Private Draft & Notes (Desktop)](screenshots/07-sam-private-draft-desktop.png)

### Persona 3 — Priya (Experienced speaker on Diploma & Applied Public Speaking, Desktop `1280×800`)
- Recorded prior `F1` completion using the plain-English **"Already completed before joining?"** flow.
- Saw Foundation (`5/5`) and Achievement (`5/5`) auto-collapsed with **Diploma in Public Speaking** auto-expanded showing `3 mandatory (0/3)` and `any 2 of 4 optional (0/2)`.
- Logged `DM3` (*Using Presentation Aids*) assigned to David with slides (`presentation-aids.pdf`) shared **`Me + my Evaluator`**.
- Logged `AP1` (*Applied Speech 1*) with Purpose (`Persuade`), Measurable Objective, and Audience Confirmation (`Confirmed`).
- Opened **Record of Achievement** (`?tab=record`) and verified all 4 track summary cards (`5/5`, `5/5`, `0/5`, `1/6`).
- **Screenshots:**
  - [Diploma Active Accordion (Desktop)](screenshots/08-priya-diploma-active-desktop.png)
  - [Diploma & Prior Speeches (Desktop)](screenshots/09-priya-speeches-desktop.png)
  - [Record of Achievement (Desktop)](screenshots/10-priya-record-desktop.png)

### Persona 4 — David (Night-of Evaluator & Audience Member, Mobile `375×812`)
- Opened **Give Feedback** (`?tab=feedback`) on mobile; saw `1 due` badge on the tab and Priya's `DM3` speech at the top under **Your Assigned Evaluations**.
- Saw and verified Priya's evaluator-shared `presentation-aids.pdf` download box.
- Expanded the plain-English evaluation guide & E.E.C. reminder, recorded a `Passed` outcome, and saved the private evaluation.
- Scrolled to **Quick Encouragement for Fellow Speakers**, found Margaret's speech immediately under **Tonight's Meeting**, and sent a private encouragement note + gentle suggestion.
- Confirmed zero visibility of Priya's anonymous note on Margaret's speech, Sam's private draft/notes, or Margaret's evaluation prose on `/member/profile/[id]`.
- **Screenshots:**
  - [Give Feedback — Night-of Grouping (Mobile)](screenshots/11-david-feedback-mobile.png)
  - [Saved Evaluation & Sent Note (Mobile)](screenshots/12-david-note-sent-mobile.png)

---

## 3. Issues Found & Resolution Log

| Severity | Area | Finding | Status & Fix |
|---|---|---|---|
| **Major** | `Give Feedback` meeting grouping (`AudienceFeedbackSection.tsx`) | Future planned speeches (e.g. `15 January 2027`) were labelled `"Latest Meeting"` and appeared above `"Tonight's Meeting"` on night-of mobile view. | **Fixed & Re-verified:** Grouped as **Tonight's Meeting** first, then past meetings (newest first, labelled `"Latest Meeting"` when no meeting is today), then **Upcoming** planned drafts at the bottom. Confirmed in updated `11-david-feedback-mobile.png`. |
| **Major** | Mobile tab pill badges (`speeches.css`) | On `375px` mobile, `"2 new"` and `"1 due"` wrapped onto two lines inside their pill badges. | **Fixed & Re-verified:** Added `white-space: nowrap; flex-shrink: 0;` on `.speeches-tab__badge` and tuned mobile tab wrapping/padding. Confirmed crisp single-line badges in updated `02-margaret-progress-mobile.png` and `11-david-feedback-mobile.png`. |
| **Minor** | Form spacing & placeholder clipping (`speeches.css`) | Long `<select>` text touched the native chevron arrow, and the `"Additional Encouragement or Notes"` textarea clipped the third line of its placeholder. | **Fixed & Re-verified:** Added `padding-right: 36px` on `select.wsc-input` and `height: auto; min-height: 112px;` on `.wsc-textarea`. Confirmed in updated `03-margaret-add-modal-mobile.png` and `11-david-feedback-mobile.png`. |
| **Minor** | Redundant privacy badge text (`SpeechAttachmentsPanel.tsx`) | Private badge rendered `"PRIVATE: ONLY ME (PRIVATE)"`. | **Fixed & Re-verified:** Simplified to `"Only me (private)"`, `"Shared with Evaluator"`, and `"Shared with Club"`. Confirmed in updated `05-margaret-slip-uploaded-mobile.png`. |
| **Minor** | Date middot spacing (`SpeechCard.tsx`) | Missing space before `· Planned:` on speech card metadata row. | **Fixed & Re-verified:** Added leading space (` · Planned:`). Confirmed in updated `04-margaret-speeches-mobile.png`. |
| **Major (Pre-existing, Out of Scope)** | Shared `PortalNav` header (`src/components/PortalNav.tsx`) | On `375px` mobile, the existing top navigation bar clips `"Winchburgh"` and `"Log out"` at the edges, and contains `< 44px` link heights. | **Logged for follow-up:** Outside the Speech Tracker blast radius for this branch; recommend a dedicated mobile `PortalNav` drawer/menu fix. |

---

## 4. Privacy & Security Verification Results

| Check | Result | Detail |
|---|---|---|
| `margaret_sees_eval_and_masked_anon_note` | **PASS** | Margaret sees David's evaluation and Priya's anonymous note as `Club Member` (no author name leak). |
| `david_sees_priya_evaluator_shared_slides` | **PASS** | Assigned evaluator David can access Priya's `presentation-aids.pdf` (`visibility = 'evaluator'`). |
| `david_ui_cannot_see_priya_note_on_margaret` | **PASS** | David's UI does not render Priya's anonymous note on Margaret's speech. |
| `david_blocked_from_sam_private_attachment_route` | **PASS** | `GET /api/speeches/attachments/<sam-id>` returned HTTP `404` for David. |
| `rls_david_cannot_read_sam_private_notes` | **PASS** | Direct Supabase PostgREST query returned `0` rows. |
| `rls_david_cannot_read_sam_private_materials` | **PASS** | Direct Supabase PostgREST query returned `0` rows. |
| `rls_david_cannot_read_priya_audience_note_on_margaret` | **PASS** | Direct PostgREST query returned only David's own `1` row (Priya's note excluded). |
| `speeches_legacy_prose_columns_are_null` | **PASS** | `feedback_notes`, `evaluation_strengths`, and `evaluation_improvements` are all `NULL` on `public.speeches`. |
| `profile_page_hides_private_eval_from_others` | **PASS** | `/member/profile/<margaret-id>` viewed by David displays zero written evaluation prose. |

---

## 5. Accessibility & Responsive Metrics

| Persona / Screen | Viewport | Overflow | Inputs < 16px | Small Targets (Speech Tracker) |
|---|---|---|---|---|
| Margaret — Dashboard | `375×812` | No (`375/375`) | None | Pre-existing dashboard/nav links |
| Margaret — My Progress | `375×812` | No (`375/375`) | None | 0 (only 9 in shared `PortalNav`) |
| Margaret — Add Speech Modal | `375×812` | No (`375/375`) | None | 0 (only 9 in shared `PortalNav`) |
| Margaret — My Speeches | `375×812` | No (`375/375`) | None | 0 (only 9 in shared `PortalNav`) |
| Sam — My Progress | `1280×800` | No (`1280/1280`) | None | 0 (only 9 in shared `PortalNav`) |
| Sam — My Speeches | `375×812` | No (`375/375`) | None | 0 (only 9 in shared `PortalNav`) |
| Priya — Diploma Progress | `1280×800` | No (`1280/1280`) | None | 0 (only 9 in shared `PortalNav`) |
| Priya — Record of Achievement | `1280×800` | No (`1280/1280`) | None | 0 (only 9 in shared `PortalNav`) |
| David — Give Feedback | `375×812` | No (`375/375`) | None | 0 (only 9 in shared `PortalNav`) |
