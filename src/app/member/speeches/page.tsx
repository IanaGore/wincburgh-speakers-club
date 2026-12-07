import { createClient } from '@/utils/supabase/server'
import EyebrowLabel from '@/components/ui/EyebrowLabel'
import {
  GENERAL_PATHWAY_CODE,
  GENERAL_PATHWAY_LABEL,
  PATHWAY_DEFINITIONS,
  computePathwaySummary,
} from '@/lib/pathways'
import { extractMeetingDate } from '@/lib/speech-sync'
import { logSpeech } from './actions'
import SpeechTimeline from './SpeechTimeline'
import EvaluationCard from './EvaluationCard'
import AudienceFeedbackSection from './AudienceFeedbackSection'
import PathwayTracker from './PathwayTracker'
import RecordOfAchievement from './RecordOfAchievement'
import {
  fmtDate,
  type AudienceNoteItem,
  type ClubSpeechForAudienceItem,
  type EvaluationSpeechItem,
  type ManualProgressItem,
  type MeetingOption,
  type MemberOption,
  type PrivateNoteItem,
  type RoleHistoryItem,
  type SpeechItem,
} from './types'
import './speeches.css'

function extractRelName(rel: unknown): string | null {
  if (!rel) return null
  if (Array.isArray(rel)) {
    return (rel[0] as { full_name?: string | null } | undefined)?.full_name ?? null
  }
  if (typeof rel === 'object') {
    return (rel as { full_name?: string | null }).full_name ?? null
  }
  return null
}

function extractRelField(rel: unknown, key: string): string | null {
  if (!rel) return null
  if (Array.isArray(rel)) {
    const first = rel[0] as Record<string, string | null | undefined> | undefined
    return first?.[key] ?? null
  }
  if (typeof rel === 'object') {
    return (rel as Record<string, string | null | undefined>)[key] ?? null
  }
  return null
}

function getDateWindow() {
  const now = new Date()
  const todayIso = now.toISOString().slice(0, 10)
  const past = new Date(now)
  past.setUTCDate(past.getUTCDate() - 60)
  const ahead = new Date(now)
  ahead.setUTCDate(ahead.getUTCDate() + 30)
  return {
    todayIso,
    sixtyDaysAgo: past.toISOString().slice(0, 10),
    thirtyDaysAhead: ahead.toISOString().slice(0, 10),
  }
}

export default async function SpeechesPage({
  searchParams,
}: {
  searchParams: Promise<{ logged?: string; error?: string }>
}) {
  const { logged, error: logError } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { todayIso, sixtyDaysAgo, thirtyDaysAhead } = getDateWindow()

  const [
    profileRes,
    mySpeechesRes,
    privateNotesRes,
    evaluatingRes,
    clubSpeechesRes,
    pathwayProgressRes,
    myAssignmentsRes,
    meetingsRes,
    directoryRes,
  ] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).single(),
    supabase
      .from('speeches')
      .select(`
        id, title, speech_date, meeting_id, meeting_assignment_id, pathway, project,
        target_length, actual_length, chair_intro, status,
        evaluator_id, feedback_notes, evaluation_strengths, evaluation_improvements,
        evaluation_next_focus, evaluation_outcome, evaluated_at, created_at,
        meeting:meetings(meeting_date),
        evaluator:profiles!speeches_evaluator_id_fkey(full_name),
        assignment:meeting_assignments!speeches_meeting_assignment_id_fkey(role_name)
      `)
      .eq('member_id', user.id)
      .order('speech_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('speech_private_notes')
      .select('speech_id, focus_goal, prep_notes, reflection_notes, updated_at')
      .eq('member_id', user.id),
    supabase
      .from('speeches')
      .select(`
        id, title, speech_date, pathway, target_length, chair_intro,
        feedback_notes, evaluation_strengths, evaluation_improvements,
        evaluation_next_focus, evaluation_outcome, evaluated_at, created_at,
        meeting:meetings(meeting_date),
        speaker:profiles!speeches_member_id_fkey(full_name)
      `)
      .eq('evaluator_id', user.id)
      .order('speech_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('speeches')
      .select(`
        id, title, speech_date, pathway, chair_intro,
        meeting:meetings(meeting_date),
        speaker:profiles!speeches_member_id_fkey(full_name)
      `)
      .neq('member_id', user.id)
      .gte('speech_date', sixtyDaysAgo)
      .lte('speech_date', thirtyDaysAhead)
      .order('speech_date', { ascending: false })
      .limit(12),
    supabase
      .from('speech_pathway_progress')
      .select('pathway_code, completed, completed_at, speech_title')
      .eq('member_id', user.id),
    supabase
      .from('meeting_assignments')
      .select('id, role_name, meetings(meeting_date, theme)')
      .eq('member_id', user.id),
    supabase
      .from('meetings')
      .select('id, meeting_date, theme')
      .order('meeting_date', { ascending: false }),
    supabase.rpc('get_member_directory'),
  ])

  let memberOptions: MemberOption[] = []
  if (!directoryRes.error && directoryRes.data) {
    memberOptions = directoryRes.data as MemberOption[]
  } else {
    const { data: fallbackProfiles } = await supabase
      .from('profiles')
      .select('id, full_name')
      .not('full_name', 'is', null)
      .order('full_name')
    memberOptions = (fallbackProfiles ?? []).map(p => ({
      id: p.id,
      full_name: p.full_name || 'Member',
    }))
  }
  const evaluatorOptions = memberOptions.filter(p => p.id !== user.id)

  const mySpeechRows = mySpeechesRes.data ?? []
  const clubSpeechRows = clubSpeechesRes.data ?? []
  const relevantSpeechIds = Array.from(
    new Set([
      ...mySpeechRows.map(s => s.id),
      ...clubSpeechRows.map(s => s.id),
    ]),
  )

  const audienceNotesBySpeech = new Map<string, AudienceNoteItem[]>()
  if (relevantSpeechIds.length > 0) {
    const { data: rawNotes } = await supabase
      .from('speech_audience_notes')
      .select('id, speech_id, author_id, note, is_anonymous, created_at, author:profiles!speech_audience_notes_author_id_fkey(full_name)')
      .in('speech_id', relevantSpeechIds)
      .order('created_at', { ascending: false })

    for (const row of rawNotes ?? []) {
      const isMine = row.author_id === user.id
      const hideAuthor = Boolean(row.is_anonymous) && !isMine
      const item: AudienceNoteItem = {
        id: row.id,
        speech_id: row.speech_id,
        note: row.note,
        is_anonymous: Boolean(row.is_anonymous),
        // Never leak anonymous author names to other members in RSC props
        author_name: hideAuthor
          ? 'Club Member'
          : row.is_anonymous && isMine
            ? `${extractRelName(row.author) || 'You'} (anonymous to others)`
            : extractRelName(row.author) || 'Club Member',
        is_mine: isMine,
        created_at: row.created_at,
      }
      const list = audienceNotesBySpeech.get(row.speech_id) ?? []
      list.push(item)
      audienceNotesBySpeech.set(row.speech_id, list)
    }
  }

  const privateNotesMap = new Map<string, PrivateNoteItem>()
  for (const pn of privateNotesRes.data ?? []) {
    privateNotesMap.set(pn.speech_id, pn)
  }

  const unifiedSpeeches: SpeechItem[] = mySpeechRows.map(row => ({
    id: row.id,
    title: row.title,
    speech_date: row.speech_date ?? extractMeetingDate(row.meeting),
    meeting_id: row.meeting_id,
    meeting_assignment_id: row.meeting_assignment_id,
    session_role_name: extractRelField(row.assignment, 'role_name'),
    pathway: row.pathway,
    project: row.project,
    target_length: row.target_length,
    actual_length: row.actual_length,
    chair_intro: row.chair_intro,
    status: row.status ?? 'delivered',
    evaluator_id: row.evaluator_id,
    evaluator_name: extractRelName(row.evaluator),
    feedback_notes: row.feedback_notes,
    evaluation_strengths: row.evaluation_strengths,
    evaluation_improvements: row.evaluation_improvements,
    evaluation_next_focus: row.evaluation_next_focus,
    evaluation_outcome: row.evaluation_outcome,
    evaluated_at: row.evaluated_at,
    private_note: privateNotesMap.get(row.id) ?? null,
    audience_notes: audienceNotesBySpeech.get(row.id) ?? [],
  }))

  const evaluatingSpeeches: EvaluationSpeechItem[] = (evaluatingRes.data ?? []).map(row => ({
    id: row.id,
    title: row.title,
    speaker_name: extractRelName(row.speaker) || 'Unknown Speaker',
    speech_date: row.speech_date ?? extractMeetingDate(row.meeting),
    pathway: row.pathway,
    target_length: row.target_length,
    chair_intro: row.chair_intro,
    feedback_notes: row.feedback_notes,
    evaluation_strengths: row.evaluation_strengths,
    evaluation_improvements: row.evaluation_improvements,
    evaluation_next_focus: row.evaluation_next_focus,
    evaluation_outcome: row.evaluation_outcome,
    evaluated_at: row.evaluated_at,
  }))

  const clubSpeechesForAudience: ClubSpeechForAudienceItem[] = clubSpeechRows.map(row => ({
    id: row.id,
    title: row.title,
    speaker_name: extractRelName(row.speaker) || 'Club Member',
    speech_date: row.speech_date ?? extractMeetingDate(row.meeting),
    pathway: row.pathway,
    chair_intro: row.chair_intro,
    audience_notes: audienceNotesBySpeech.get(row.id) ?? [],
  }))

  const roleHistory: RoleHistoryItem[] = (myAssignmentsRes.data ?? [])
    .map(row => ({
      id: row.id,
      role_name: row.role_name,
      meeting_date: extractMeetingDate(row.meetings),
      theme: extractRelField(row.meetings, 'theme'),
    }))
    .filter(r => !r.meeting_date || r.meeting_date <= todayIso)
    .sort((a, b) => (b.meeting_date ?? '').localeCompare(a.meeting_date ?? ''))

  const manualProgress = (pathwayProgressRes.data ?? []) as ManualProgressItem[]
  const pathwaySummary = computePathwaySummary(unifiedSpeeches, manualProgress, todayIso)

  const meetings: MeetingOption[] = (meetingsRes.data ?? []) as MeetingOption[]
  const memberName = profileRes.data?.full_name || 'Member'

  return (
    <main id="main-content" className="speeches-page">
      <header className="speeches-header no-print">
        <EyebrowLabel>Member</EyebrowLabel>
        <h1>Speech Tracker</h1>
      </header>

      <div className="speeches-layout">
        <div className="speeches-main">
          {/* Unified Speeches Timeline */}
          <section className="speeches-section no-print">
            <h2>My Speeches</h2>
            <p className="speeches-section__hint">
              All your upcoming session slots, delivered club speeches, and historical entries in
              one editable timeline.
            </p>
            <SpeechTimeline
              speeches={unifiedSpeeches}
              meetings={meetings}
              evaluatorOptions={evaluatorOptions}
              todayIso={todayIso}
            />
          </section>

          {/* Evaluating Speeches (session-paired + manual) */}
          {evaluatingSpeeches.length > 0 && (
            <section className="speeches-section speeches-section--evals no-print">
              <h2>Speeches You&apos;re Evaluating</h2>
              <p className="speeches-section__hint">
                Includes session speeches paired with your Evaluator role and any speeches assigned
                to you directly.
              </p>
              <div className="speeches-list">
                {evaluatingSpeeches.map(speech => (
                  <EvaluationCard key={speech.id} speech={speech} />
                ))}
              </div>
            </section>
          )}

          {/* ASC Pathway Progress */}
          <PathwayTracker summary={pathwaySummary} />

          {/* Audience Mini-Feedback Slips */}
          <AudienceFeedbackSection speeches={clubSpeechesForAudience} />

          {/* Record of Achievement & Role History (+ Printable View) */}
          <RecordOfAchievement
            memberName={memberName}
            speeches={unifiedSpeeches}
            pathwaySummary={pathwaySummary}
            roleHistory={roleHistory}
            todayIso={todayIso}
          />
        </div>

        {/* Sidebar: Log Speech Form */}
        <aside className="speeches-sidebar wsc-card no-print">
          {logged ? (
            <div className="speeches-confirm">
              <div className="speeches-confirm__icon">✓</div>
              <h2>Speech logged!</h2>
              <p className="speeches-sidebar__hint">
                &ldquo;{decodeURIComponent(logged)}&rdquo; added to your tracker.
              </p>
              <a href="/member/speeches" className="speeches-confirm__link">
                + Log another
              </a>
            </div>
          ) : logError ? (
            <div className="speeches-error">
              <p className="speeches-error__message">Something went wrong saving your speech.</p>
              <a href="/member/speeches" className="speeches-confirm__link">
                Try again
              </a>
            </div>
          ) : (
            <>
              <h2>Log a Speech</h2>
              <p className="speeches-sidebar__hint">
                Add a historical speech, external talk, or plan a future draft.
              </p>
              <form action={logSpeech} className="speeches-form">
                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-title">
                    Title *
                  </label>
                  <input
                    id="speech-title"
                    type="text"
                    name="title"
                    required
                    maxLength={200}
                    className="wsc-input"
                  />
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-date">
                    Speech Date *
                  </label>
                  <input
                    id="speech-date"
                    type="date"
                    name="speech_date"
                    required
                    className="wsc-input"
                  />
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-pathway">
                    ASC Level / Category
                  </label>
                  <select id="speech-pathway" name="pathway" className="wsc-input">
                    <option value="">Select ASC level…</option>
                    <optgroup label="Foundation">
                      {PATHWAY_DEFINITIONS.foundation.map(item => (
                        <option key={item.code} value={item.code}>
                          {item.code} — {item.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Advanced (Certificate of Achievement)">
                      {PATHWAY_DEFINITIONS.advanced.map(item => (
                        <option key={item.code} value={item.code}>
                          {item.code} — {item.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Other">
                      <option value={GENERAL_PATHWAY_CODE}>{GENERAL_PATHWAY_LABEL}</option>
                    </optgroup>
                  </select>
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-target-length">
                    Estimated Length
                  </label>
                  <input
                    id="speech-target-length"
                    type="text"
                    name="target_length"
                    maxLength={50}
                    defaultValue="6 - 8 minutes"
                    className="wsc-input"
                  />
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-actual-length">
                    Actual Time (if delivered)
                  </label>
                  <input
                    id="speech-actual-length"
                    type="text"
                    name="actual_length"
                    maxLength={50}
                    placeholder="e.g. 6m 45s"
                    className="wsc-input"
                  />
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-meeting">
                    Link to a session (optional)
                  </label>
                  <select id="speech-meeting" name="meeting_id" className="wsc-input">
                    <option value="">Select a meeting…</option>
                    {meetings.map(m => (
                      <option key={m.id} value={m.id}>
                        {fmtDate(m.meeting_date)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-evaluator">
                    Evaluator
                  </label>
                  <select id="speech-evaluator" name="evaluator_id" className="wsc-input">
                    <option value="">Select evaluator…</option>
                    {evaluatorOptions.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.full_name || 'Unnamed'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-chair-intro">
                    Aim / Intro for Chair (optional)
                  </label>
                  <textarea
                    id="speech-chair-intro"
                    name="chair_intro"
                    rows={2}
                    maxLength={500}
                    placeholder="Short speech aim or introduction note…"
                    className="wsc-textarea speech-edit-form__textarea"
                  />
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-project">
                    Notes / Event (optional)
                  </label>
                  <input
                    id="speech-project"
                    type="text"
                    name="project"
                    maxLength={200}
                    placeholder="e.g. Club contest, external talk"
                    className="wsc-input"
                  />
                </div>

                <div className="speeches-form__field">
                  <label className="wsc-label" htmlFor="speech-focus-goal">
                    Private Focus Goal (only you see this)
                  </label>
                  <input
                    id="speech-focus-goal"
                    type="text"
                    name="focus_goal"
                    maxLength={200}
                    placeholder="e.g. Hold pauses after key lines"
                    className="wsc-input"
                  />
                </div>

                <button type="submit" className="wsc-btn wsc-btn-primary">
                  Log Speech
                </button>
              </form>
            </>
          )}
        </aside>
      </div>
    </main>
  )
}
