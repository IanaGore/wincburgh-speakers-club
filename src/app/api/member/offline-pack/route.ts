import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { formatMeetingAgendaText } from '@/lib/agenda-format'
import { sortAssignments } from '@/lib/assignments'
import { extractMeetingDate } from '@/lib/speech-sync'
import type {
  OfflineAdminMeeting,
  OfflineAttachmentMeta,
  OfflineAudienceNote,
  OfflineClubSpeech,
  OfflineEvaluatingSpeech,
  OfflineMeeting,
  OfflineMeetingPack,
  OfflineMySpeech,
  OfflineRoleGuide,
  OfflineSharedMaterial,
} from '@/lib/pwa/types'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, private',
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

export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS })
  }

  const { todayIso, ninetyDaysAgo, thirtyDaysAhead } = getDateWindow()

  const [
    profileRes,
    upcomingMeetingsRes,
    mySpeechesRes,
    evaluatingRes,
    clubSpeechesRes,
    rolesRes,
    roleResourcesRes,
  ] = await Promise.all([
    supabase.from('profiles').select('full_name, is_admin').eq('id', user.id).single(),
    supabase
      .from('meetings')
      .select(`
        id, meeting_date, theme, agenda_notes,
        meeting_assignments (
          id, role_name, member_id, sort_order, speech_title, speech_level, speech_length,
          profiles ( full_name )
        )
      `)
      .gte('meeting_date', todayIso)
      .order('meeting_date', { ascending: true })
      .limit(5),
    supabase
      .from('speeches')
      .select(`
        id, title, speech_date, pathway, target_length, status,
        evaluation_outcome, evaluated_at, created_at,
        meeting:meetings(meeting_date),
        evaluator:profiles!speeches_evaluator_id_fkey(full_name)
      `)
      .eq('member_id', user.id)
      .order('speech_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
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
    supabase.from('roles').select('id, name, slug, description').order('sort_order'),
    supabase
      .from('role_resources')
      .select(
        'id, role_id, title, body, sort_order, role_resource_files (id, file_name, storage_path, mime_type, size, sort_order)',
      )
      .eq('is_published', true)
      .order('sort_order'),
  ])

  const profile = profileRes.data
  const isAdmin = Boolean(profile?.is_admin)

  const mySpeechRows = mySpeechesRes.data ?? []
  const evalRows = evaluatingRes.data ?? []
  const clubRows = clubSpeechesRes.data ?? []

  const mySpeechIds = mySpeechRows.map((s) => s.id)
  const evalSpeechIds = evalRows.map((s) => s.id)
  const clubSpeechIds = clubRows.map((s) => s.id)
  const evalAndMineIds = Array.from(new Set([...mySpeechIds, ...evalSpeechIds]))
  const allRelevantIds = Array.from(new Set([...evalAndMineIds, ...clubSpeechIds]))

  const [evaluationsRes, materialsRes, attachmentsRes, myNotesRes, mySentNotesRes] =
    await Promise.all([
      evalAndMineIds.length > 0
        ? supabase
            .from('speech_evaluations')
            .select(
              'speech_id, strengths, improvements, next_focus, additional_notes, outcome, evaluated_at',
            )
            .in('speech_id', evalAndMineIds)
        : Promise.resolve({ data: [] }),
      allRelevantIds.length > 0
        ? supabase
            .from('speech_materials')
            .select('speech_id, script_text, external_url, external_label')
            .in('speech_id', allRelevantIds)
        : Promise.resolve({ data: [] }),
      allRelevantIds.length > 0
        ? supabase
            .from('speech_attachments')
            .select('id, speech_id, kind, file_name, mime_type, size_bytes')
            .in('speech_id', allRelevantIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      mySpeechIds.length > 0
        ? supabase
            .from('speech_audience_notes')
            .select(
              'id, speech_id, note, suggestion, is_anonymous, created_at, author:profiles!speech_audience_notes_author_id_fkey(full_name)',
            )
            .in('speech_id', mySpeechIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      clubSpeechIds.length > 0
        ? supabase
            .from('speech_audience_notes')
            .select('id, speech_id, note, suggestion, is_anonymous, created_at')
            .in('speech_id', clubSpeechIds)
            .eq('author_id', user.id)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
    ])

  const evalBySpeech = new Map<string, OfflineMySpeech['evaluation']>()
  for (const ev of evaluationsRes.data ?? []) {
    evalBySpeech.set(ev.speech_id, {
      strengths: ev.strengths ?? null,
      improvements: ev.improvements ?? null,
      next_focus: ev.next_focus ?? null,
      additional_notes: ev.additional_notes ?? null,
      outcome: ev.outcome ?? null,
      evaluated_at: ev.evaluated_at ?? null,
    })
  }

  const materialBySpeech = new Map<string, OfflineSharedMaterial>()
  for (const mat of materialsRes.data ?? []) {
    materialBySpeech.set(mat.speech_id, {
      script_text: mat.script_text ?? null,
      external_url: mat.external_url ?? null,
      external_label: mat.external_label ?? null,
    })
  }

  const attachmentsBySpeech = new Map<string, OfflineAttachmentMeta[]>()
  for (const att of attachmentsRes.data ?? []) {
    const list = attachmentsBySpeech.get(att.speech_id) ?? []
    list.push({
      id: att.id,
      kind: att.kind,
      file_name: att.file_name,
      mime_type: att.mime_type,
      size_bytes: att.size_bytes,
    })
    attachmentsBySpeech.set(att.speech_id, list)
  }

  const notesForMine = new Map<string, OfflineAudienceNote[]>()
  for (const row of myNotesRes.data ?? []) {
    const isAnon = Boolean(row.is_anonymous)
    const list = notesForMine.get(row.speech_id) ?? []
    list.push({
      id: row.id,
      note: row.note,
      suggestion: row.suggestion ?? null,
      is_anonymous: isAnon,
      // Never leak anonymous author names
      author_name: isAnon ? 'Club Member' : extractRelName(row.author) || 'Club Member',
      created_at: row.created_at,
    })
    notesForMine.set(row.speech_id, list)
  }

  const mySentNotes = new Map<string, OfflineAudienceNote[]>()
  for (const row of mySentNotesRes.data ?? []) {
    const isAnon = Boolean(row.is_anonymous)
    const list = mySentNotes.get(row.speech_id) ?? []
    list.push({
      id: row.id,
      note: row.note,
      suggestion: row.suggestion ?? null,
      is_anonymous: isAnon,
      author_name: isAnon ? 'You (anonymous to speaker)' : 'You',
      created_at: row.created_at,
    })
    mySentNotes.set(row.speech_id, list)
  }

  const upcomingMeetings: OfflineMeeting[] = (upcomingMeetingsRes.data ?? []).map((m) => ({
    id: m.id,
    meeting_date: m.meeting_date,
    theme: m.theme ?? null,
    agenda_notes: m.agenda_notes ?? null,
    assignments: Array.isArray(m.meeting_assignments)
      ? sortAssignments(m.meeting_assignments).map((a) => ({
          id: a.id,
          role_name: a.role_name,
          member_id: a.member_id ?? null,
          assignee_name: extractRelName(a.profiles),
          speech_title: a.speech_title ?? null,
          speech_level: a.speech_level ?? null,
          speech_length: a.speech_length ?? null,
        }))
      : [],
  }))

  const mySpeeches: OfflineMySpeech[] = mySpeechRows.map((s) => ({
    id: s.id,
    title: s.title,
    speech_date: s.speech_date ?? extractMeetingDate(s.meeting),
    pathway: s.pathway ?? null,
    target_length: s.target_length ?? null,
    status: s.status ?? 'delivered',
    evaluator_name: extractRelName(s.evaluator),
    evaluation_outcome: s.evaluation_outcome ?? null,
    evaluation: evalBySpeech.get(s.id) ?? null,
    audience_notes: notesForMine.get(s.id) ?? [],
  }))

  const evaluatingSpeeches: OfflineEvaluatingSpeech[] = evalRows.map((s) => ({
    id: s.id,
    title: s.title,
    speech_date: s.speech_date ?? extractMeetingDate(s.meeting),
    pathway: s.pathway ?? null,
    target_length: s.target_length ?? null,
    speaker_name: extractRelName(s.speaker) || 'Member',
    chair_intro: s.chair_intro ?? null,
    applied_purpose: s.applied_purpose ?? null,
    applied_objective: s.applied_objective ?? null,
    applied_audience_confirmed: s.applied_audience_confirmed ?? null,
    evaluation: evalBySpeech.get(s.id) ?? null,
    shared_material: materialBySpeech.get(s.id) ?? null,
    attachments: attachmentsBySpeech.get(s.id) ?? [],
  }))

  const clubSpeeches: OfflineClubSpeech[] = clubRows.map((s) => ({
    id: s.id,
    title: s.title,
    speech_date: s.speech_date ?? extractMeetingDate(s.meeting),
    pathway: s.pathway ?? null,
    speaker_name: extractRelName(s.speaker) || 'Member',
    chair_intro: s.chair_intro ?? null,
    shared_material: materialBySpeech.get(s.id) ?? null,
    attachments: attachmentsBySpeech.get(s.id) ?? [],
    my_notes: mySentNotes.get(s.id) ?? [],
  }))

  const resourcesByRole = new Map<string, OfflineRoleGuide['resources']>()
  for (const res of roleResourcesRes.data ?? []) {
    const files = Array.isArray(res.role_resource_files)
      ? res.role_resource_files
          .toSorted((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((f) => ({
            id: f.id,
            file_name: f.file_name,
            public_url: supabase.storage.from('site-media').getPublicUrl(f.storage_path).data
              .publicUrl,
            mime_type: f.mime_type ?? null,
            size: f.size ?? null,
          }))
      : []

    const list = resourcesByRole.get(res.role_id) ?? []
    list.push({
      id: res.id,
      title: res.title,
      body: res.body ?? '',
      files,
    })
    resourcesByRole.set(res.role_id, list)
  }

  const roles: OfflineRoleGuide[] = (rolesRes.data ?? []).map((role) => ({
    id: role.id,
    name: role.name,
    slug: role.slug,
    description: role.description ?? null,
    resources: resourcesByRole.get(role.id) ?? [],
  }))

  let adminMeetings: OfflineAdminMeeting[] | null = null
  if (isAdmin) {
    const { data: allAdminMeetings } = await supabase
      .from('meetings')
      .select('id, meeting_date, theme, agenda_notes, summary_notes, meeting_assignments(id, role_name, member_id, sort_order, speech_title, speech_level, speech_length, profiles(full_name))')
      .gte('meeting_date', todayIso)
      .order('meeting_date', { ascending: true })
      .limit(10)

    const adminMeetingIds = (allAdminMeetings ?? []).map((m) => m.id)

    const [linkedSpeechesRes, attendanceRes, membersCountRes] = await Promise.all([
      adminMeetingIds.length > 0
        ? supabase
            .from('speeches')
            .select('meeting_id, meeting_assignment_id, chair_intro')
            .in('meeting_id', adminMeetingIds)
            .not('meeting_assignment_id', 'is', null)
        : Promise.resolve({ data: [] }),
      adminMeetingIds.length > 0
        ? supabase
            .from('meeting_attendance')
            .select('meeting_id, attended')
            .in('meeting_id', adminMeetingIds)
        : Promise.resolve({ data: [] }),
      supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .not('full_name', 'is', null),
    ])

    const introByAssignment = new Map<string, string | null>()
    for (const ls of linkedSpeechesRes.data ?? []) {
      if (ls.meeting_assignment_id) {
        introByAssignment.set(ls.meeting_assignment_id, ls.chair_intro ?? null)
      }
    }

    const presentByMeeting = new Map<string, number>()
    for (const row of attendanceRes.data ?? []) {
      if (row.attended) {
        presentByMeeting.set(row.meeting_id, (presentByMeeting.get(row.meeting_id) ?? 0) + 1)
      }
    }

    const totalMembers = membersCountRes.count ?? 0

    adminMeetings = (allAdminMeetings ?? []).map((m) => {
      const rawAssignments = Array.isArray(m.meeting_assignments)
        ? sortAssignments(m.meeting_assignments)
        : []
      const assignmentsWithIntro = rawAssignments.map((a) => ({
        ...a,
        chair_intro: introByAssignment.get(a.id) ?? null,
      }))
      return {
        id: m.id,
        meeting_date: m.meeting_date,
        theme: m.theme ?? null,
        agenda_notes: m.agenda_notes ?? null,
        assignments: assignmentsWithIntro.map((a) => ({
          id: a.id,
          role_name: a.role_name,
          member_id: a.member_id ?? null,
          assignee_name: extractRelName(a.profiles),
          speech_title: a.speech_title ?? null,
          speech_level: a.speech_level ?? null,
          speech_length: a.speech_length ?? null,
          chair_intro: a.chair_intro,
        })),
        formattedAgendaText: formatMeetingAgendaText({
          meeting_date: m.meeting_date,
          theme: m.theme,
          agenda_notes: m.agenda_notes,
          meeting_assignments: assignmentsWithIntro,
        }),
        summary_notes: m.summary_notes ?? null,
        present_count: presentByMeeting.get(m.id) ?? 0,
        total_members: totalMembers,
      }
    })
  }

  const pack: OfflineMeetingPack = {
    version: 1,
    syncedAt: new Date().toISOString(),
    userId: user.id,
    isAdmin,
    fullName: profile?.full_name ?? null,
    upcomingMeetings,
    mySpeeches,
    evaluatingSpeeches,
    clubSpeeches,
    roles,
    adminMeetings,
  }

  return NextResponse.json(pack, { status: 200, headers: NO_STORE_HEADERS })
}
