import Link from 'next/link'
import { createClient } from '@/utils/supabase/server'
import EyebrowLabel from '@/components/ui/EyebrowLabel'
import { computePathwaySummary, computeTrackProgress } from '@/lib/pathways'
import { extractMeetingDate } from '@/lib/speech-sync'
import SpeechesBannerAndModal from './SpeechesBannerAndModal'
import NotificationToggle from './NotificationToggle'
import PathwayTracker from './PathwayTracker'
import SpeechTimeline from './SpeechTimeline'
import EvaluationCard from './EvaluationCard'
import AudienceFeedbackSection from './AudienceFeedbackSection'
import RecordOfAchievement from './RecordOfAchievement'
import type {
  AudienceNoteItem,
  ClubSpeechForAudienceItem,
  EvaluationSpeechItem,
  ManualProgressItem,
  MeetingOption,
  MemberOption,
  PrivateNoteItem,
  RoleHistoryItem,
  SpeechAttachmentItem,
  SpeechEvaluationItem,
  SpeechItem,
  SpeechMaterialItem,
} from './types'
import './speeches.css'

type TabKey = 'progress' | 'speeches' | 'feedback' | 'record'

function parseTab(raw: string | undefined): TabKey {
  if (raw === 'speeches' || raw === 'feedback' || raw === 'record') return raw
  return 'progress'
}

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
  past.setUTCDate(past.getUTCDate() - 90)
  const ahead = new Date(now)
  ahead.setUTCDate(ahead.getUTCDate() + 30)
  return {
    todayIso,
    ninetyDaysAgo: past.toISOString().slice(0, 10),
    thirtyDaysAhead: ahead.toISOString().slice(0, 10),
  }
}

export default async function SpeechesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; logged?: string; error?: string }>
}) {
  const { tab: rawTab, logged, error: logError } = await searchParams
  const activeTab = parseTab(rawTab)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { todayIso, ninetyDaysAgo, thirtyDaysAhead } = getDateWindow()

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
    supabase
      .from('profiles')
      .select('full_name, notify_speech_feedback')
      .eq('id', user.id)
      .single(),
    supabase
      .from('speeches')
      .select(`
        id, title, speech_date, meeting_id, meeting_assignment_id, pathway, project,
        target_length, actual_length, chair_intro,
        applied_purpose, applied_objective, applied_audience_confirmed,
        status, evaluator_id, evaluation_outcome, evaluated_at, created_at,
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
        applied_purpose, applied_objective, applied_audience_confirmed,
        evaluation_outcome, evaluated_at, created_at,
        meeting:meetings(meeting_date),
        speaker:profiles!speeches_member_id_fkey(full_name)
      `)
      .eq('evaluator_id', user.id)
      .order('speech_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('speeches')
      .select(`
        id, title, speech_date, meeting_id, pathway, chair_intro,
        meeting:meetings(meeting_date, theme),
        speaker:profiles!speeches_member_id_fkey(full_name)
      `)
      .neq('member_id', user.id)
      .gte('speech_date', ninetyDaysAgo)
      .lte('speech_date', thirtyDaysAhead)
      .order('speech_date', { ascending: false })
      .limit(30),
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
  const evaluatingRows = evaluatingRes.data ?? []
  const clubSpeechRows = clubSpeechesRes.data ?? []

  const mySpeechIds = mySpeechRows.map(s => s.id)
  const evalSpeechIds = evaluatingRows.map(s => s.id)
  const clubSpeechIds = clubSpeechRows.map(s => s.id)
  const allRelevantIds = Array.from(new Set([...mySpeechIds, ...evalSpeechIds, ...clubSpeechIds]))
  const evalAndMineIds = Array.from(new Set([...mySpeechIds, ...evalSpeechIds]))

  const [evaluationsRes, materialsRes, attachmentsRes, myNotesRes, mySentNotesRes] =
    await Promise.all([
      evalAndMineIds.length > 0
        ? supabase
            .from('speech_evaluations')
            .select(
              'speech_id, evaluator_id, strengths, improvements, next_focus, additional_notes, outcome, evaluated_at, speaker_seen_at',
            )
            .in('speech_id', evalAndMineIds)
        : Promise.resolve({ data: [] as SpeechEvaluationItem[] }),
      allRelevantIds.length > 0
        ? supabase
            .from('speech_materials')
            .select('speech_id, visibility, script_text, external_url, external_label, updated_at')
            .in('speech_id', allRelevantIds)
        : Promise.resolve({ data: [] as SpeechMaterialItem[] }),
      allRelevantIds.length > 0
        ? supabase
            .from('speech_attachments')
            .select('id, speech_id, kind, file_name, mime_type, size_bytes, created_at')
            .in('speech_id', allRelevantIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] as SpeechAttachmentItem[] }),
      mySpeechIds.length > 0
        ? supabase
            .from('speech_audience_notes')
            .select(
              'id, speech_id, author_id, note, suggestion, is_anonymous, speaker_seen_at, created_at, author:profiles!speech_audience_notes_author_id_fkey(full_name)',
            )
            .in('speech_id', mySpeechIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      clubSpeechIds.length > 0
        ? supabase
            .from('speech_audience_notes')
            .select(
              'id, speech_id, author_id, note, suggestion, is_anonymous, speaker_seen_at, created_at',
            )
            .in('speech_id', clubSpeechIds)
            .eq('author_id', user.id)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
    ])

  const evaluationsBySpeech = new Map<string, SpeechEvaluationItem>()
  for (const ev of (evaluationsRes.data ?? []) as SpeechEvaluationItem[]) {
    evaluationsBySpeech.set(ev.speech_id, ev)
  }

  const materialsBySpeech = new Map<string, SpeechMaterialItem>()
  for (const mat of (materialsRes.data ?? []) as SpeechMaterialItem[]) {
    materialsBySpeech.set(mat.speech_id, mat)
  }

  const attachmentsBySpeech = new Map<string, SpeechAttachmentItem[]>()
  for (const att of (attachmentsRes.data ?? []) as SpeechAttachmentItem[]) {
    const list = attachmentsBySpeech.get(att.speech_id) ?? []
    list.push(att)
    attachmentsBySpeech.set(att.speech_id, list)
  }

  const privateNotesMap = new Map<string, PrivateNoteItem>()
  for (const pn of privateNotesRes.data ?? []) {
    privateNotesMap.set(pn.speech_id, pn)
  }

  const notesForMySpeeches = new Map<string, AudienceNoteItem[]>()
  let unreadAudienceCount = 0
  for (const row of myNotesRes.data ?? []) {
    const isAnon = Boolean(row.is_anonymous)
    if (!row.speaker_seen_at) unreadAudienceCount += 1
    const item: AudienceNoteItem = {
      id: row.id,
      speech_id: row.speech_id,
      note: row.note,
      suggestion: row.suggestion ?? null,
      is_anonymous: isAnon,
      // Never leak anonymous author names to the speaker in RSC props
      author_name: isAnon ? 'Club Member' : extractRelName(row.author) || 'Club Member',
      is_mine: false,
      speaker_seen_at: row.speaker_seen_at ?? null,
      created_at: row.created_at,
    }
    const list = notesForMySpeeches.get(row.speech_id) ?? []
    list.push(item)
    notesForMySpeeches.set(row.speech_id, list)
  }

  const mySentNotesBySpeech = new Map<string, AudienceNoteItem[]>()
  for (const row of mySentNotesRes.data ?? []) {
    const isAnon = Boolean(row.is_anonymous)
    const item: AudienceNoteItem = {
      id: row.id,
      speech_id: row.speech_id,
      note: row.note,
      suggestion: row.suggestion ?? null,
      is_anonymous: isAnon,
      author_name: isAnon ? 'You (anonymous to speaker)' : 'You',
      is_mine: true,
      speaker_seen_at: row.speaker_seen_at ?? null,
      created_at: row.created_at,
    }
    const list = mySentNotesBySpeech.get(row.speech_id) ?? []
    list.push(item)
    mySentNotesBySpeech.set(row.speech_id, list)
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
    applied_purpose: row.applied_purpose,
    applied_objective: row.applied_objective,
    applied_audience_confirmed: row.applied_audience_confirmed,
    status: row.status ?? 'delivered',
    evaluator_id: row.evaluator_id,
    evaluator_name: extractRelName(row.evaluator),
    evaluation_outcome: row.evaluation_outcome,
    evaluated_at: row.evaluated_at,
    evaluation: evaluationsBySpeech.get(row.id) ?? null,
    private_note: privateNotesMap.get(row.id) ?? null,
    material: materialsBySpeech.get(row.id) ?? null,
    attachments: attachmentsBySpeech.get(row.id) ?? [],
    audience_notes: notesForMySpeeches.get(row.id) ?? [],
  }))

  let unreadEvalCount = 0
  for (const s of unifiedSpeeches) {
    if (s.evaluation && !s.evaluation.speaker_seen_at) unreadEvalCount += 1
  }
  const unreadFeedbackCount = unreadEvalCount + unreadAudienceCount

  const evaluatingSpeeches: EvaluationSpeechItem[] = evaluatingRows.map(row => ({
    id: row.id,
    title: row.title,
    speaker_name: extractRelName(row.speaker) || 'Club Member',
    speech_date: row.speech_date ?? extractMeetingDate(row.meeting),
    pathway: row.pathway,
    target_length: row.target_length,
    chair_intro: row.chair_intro,
    applied_purpose: row.applied_purpose,
    applied_objective: row.applied_objective,
    applied_audience_confirmed: row.applied_audience_confirmed,
    evaluation_outcome: row.evaluation_outcome,
    evaluated_at: row.evaluated_at,
    evaluation: evaluationsBySpeech.get(row.id) ?? null,
    material: materialsBySpeech.get(row.id) ?? null,
    attachments: (attachmentsBySpeech.get(row.id) ?? []).filter(a => a.kind === 'speech_file'),
  }))

  const pendingEvalsCount = evaluatingSpeeches.filter(s => !s.evaluation).length

  const clubSpeechesForAudience: ClubSpeechForAudienceItem[] = clubSpeechRows.map(row => {
    const mat = materialsBySpeech.get(row.id)
    const clubOnlyMaterial = mat && mat.visibility === 'club' ? mat : null
    const clubOnlyAttachments = clubOnlyMaterial
      ? (attachmentsBySpeech.get(row.id) ?? []).filter(a => a.kind === 'speech_file')
      : []

    return {
      id: row.id,
      title: row.title,
      speaker_name: extractRelName(row.speaker) || 'Club Member',
      speech_date: row.speech_date ?? extractMeetingDate(row.meeting),
      meeting_id: row.meeting_id,
      meeting_date: extractMeetingDate(row.meeting),
      meeting_theme: extractRelField(row.meeting, 'theme'),
      pathway: row.pathway,
      chair_intro: row.chair_intro,
      my_notes: mySentNotesBySpeech.get(row.id) ?? [],
      shared_material: clubOnlyMaterial,
      shared_attachments: clubOnlyAttachments,
    }
  })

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
  const trackProgress = computeTrackProgress(pathwaySummary)

  const meetings: MeetingOption[] = (meetingsRes.data ?? []) as MeetingOption[]
  const memberName = profileRes.data?.full_name || 'Member'
  const notifyEnabled = profileRes.data?.notify_speech_feedback !== false

  return (
    <main id="main-content" className="speeches-page">
      <header className="speeches-header no-print">
        <div>
          <EyebrowLabel>Member</EyebrowLabel>
          <h1>Speech Tracker</h1>
        </div>
        <div className="speeches-header__actions">
          <Link
            href="/member/resources/guide?chapter=03-asc-pathways-and-logging-speeches"
            className="speeches-help-link"
          >
            ? Video guide
          </Link>
          <NotificationToggle initialEnabled={notifyEnabled} />
        </div>
      </header>

      {/* Top confirmation / error alert if redirected from form submission */}
      {logged && (
        <div role="status" className="speeches-toast no-print">
          <span>
            ✓ Saved &ldquo;{logged}&rdquo; to your speeches.
          </span>
          <Link href="/member/speeches?tab=speeches" className="speeches-toast__dismiss">
            Dismiss
          </Link>
        </div>
      )}
      {logError && (
        <div role="alert" className="speeches-toast speeches-toast--error no-print">
          <span>Something went wrong saving your speech. Please try again.</span>
          <Link href="/member/speeches?tab=speeches" className="speeches-toast__dismiss">
            Dismiss
          </Link>
        </div>
      )}

      {/* Encouraging Next Speech Summary + Progressive Add Speech Modal */}
      <SpeechesBannerAndModal
        trackProgress={trackProgress}
        unreadFeedbackCount={unreadFeedbackCount}
        meetings={meetings}
        evaluatorOptions={evaluatorOptions}
        todayIso={todayIso}
      />

      {/* Accessible 4-Tab Navigation */}
      <nav aria-label="Speech Tracker sections" className="speeches-tabs no-print">
        <Link
          href="/member/speeches?tab=progress"
          aria-current={activeTab === 'progress' ? 'page' : undefined}
          className={`speeches-tab${activeTab === 'progress' ? ' is-active' : ''}`}
        >
          My Progress
        </Link>
        <Link
          href="/member/speeches?tab=speeches"
          aria-current={activeTab === 'speeches' ? 'page' : undefined}
          className={`speeches-tab${activeTab === 'speeches' ? ' is-active' : ''}`}
        >
          <span>My Speeches</span>
          {unreadFeedbackCount > 0 && (
            <span className="speeches-tab__badge">{unreadFeedbackCount} new</span>
          )}
        </Link>
        <Link
          href="/member/speeches?tab=feedback"
          aria-current={activeTab === 'feedback' ? 'page' : undefined}
          className={`speeches-tab${activeTab === 'feedback' ? ' is-active' : ''}`}
        >
          <span>Give Feedback</span>
          {pendingEvalsCount > 0 && (
            <span className="speeches-tab__badge speeches-tab__badge--gold">
              {pendingEvalsCount} due
            </span>
          )}
        </Link>
        <Link
          href="/member/speeches?tab=record"
          aria-current={activeTab === 'record' ? 'page' : undefined}
          className={`speeches-tab${activeTab === 'record' ? ' is-active' : ''}`}
        >
          Record of Achievement
        </Link>
      </nav>

      {/* Active Tab Content */}
      <div className="speeches-tabpanel">
        {activeTab === 'progress' && (
          <PathwayTracker summary={pathwaySummary} trackProgress={trackProgress} />
        )}

        {activeTab === 'speeches' && (
          <section className="speeches-section no-print" aria-labelledby="speeches-heading">
            <h2 id="speeches-heading">My Speeches</h2>
            <p className="speeches-section__hint">
              Your planned speeches, past talks, private feedback, and optional script or paper
              slip uploads — all in one place.
            </p>
            <SpeechTimeline
              speeches={unifiedSpeeches}
              meetings={meetings}
              evaluatorOptions={evaluatorOptions}
              todayIso={todayIso}
            />
          </section>
        )}

        {activeTab === 'feedback' && (
          <div className="speeches-feedback-layout no-print">
            <section className="speeches-section speeches-section--evals" aria-labelledby="evals-heading">
              <h2 id="evals-heading">Your Assigned Evaluations</h2>
              <p className="speeches-section__hint">
                Speeches where you are the evaluator. Only you and the speaker can read what you
                write here.
              </p>
              {evaluatingSpeeches.length === 0 ? (
                <div className="wsc-card speech-card__empty">
                  You have no assigned evaluations right now. Volunteer for an Evaluator role on
                  your Dashboard when you&apos;d like to help.
                </div>
              ) : (
                <div className="speeches-list">
                  {evaluatingSpeeches.map(speech => (
                    <EvaluationCard key={speech.id} speech={speech} />
                  ))}
                </div>
              )}
            </section>

            <section className="speeches-section" aria-labelledby="audience-heading">
              <h2 id="audience-heading">Quick Encouragement for Fellow Speakers</h2>
              <p className="speeches-section__hint">
                Share a kind note or one gentle suggestion with another speaker. Only that speaker
                and you can see your note.
              </p>
              <AudienceFeedbackSection speeches={clubSpeechesForAudience} todayIso={todayIso} />
            </section>
          </div>
        )}

        {activeTab === 'record' && (
          <RecordOfAchievement
            memberName={memberName}
            speeches={unifiedSpeeches}
            pathwaySummary={pathwaySummary}
            trackProgress={trackProgress}
            roleHistory={roleHistory}
            todayIso={todayIso}
          />
        )}
      </div>
    </main>
  )
}
