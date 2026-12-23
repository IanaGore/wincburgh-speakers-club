import { NextResponse } from 'next/server'
import { addAudienceNoteCore, saveEvaluationCore } from '@/lib/speech-feedback'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, private',
}

const ALLOWED_AUDIENCE_KEYS = new Set(['note', 'suggestion', 'is_anonymous'])
const ALLOWED_EVAL_KEYS = new Set([
  'evaluation_strengths',
  'evaluation_improvements',
  'evaluation_next_focus',
  'feedback_notes',
  'evaluation_outcome',
  'applied_audience_confirmed',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asOptionalString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return null
  return value
}

function statusFromCode(code?: string): number {
  if (code === 'auth_required') return 401
  if (code === 'forbidden') return 403
  if (code === 'not_found') return 404
  if (code === 'server_error') return 500
  return 400
}

export async function POST(request: Request) {
  let rawBody: unknown
  try {
    const text = await request.text()
    if (text.length > 32_000) {
      return NextResponse.json(
        { ok: false, error: 'Payload too large.' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }
    rawBody = JSON.parse(text)
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: NO_STORE_HEADERS },
    )
  }

  if (!isPlainObject(rawBody)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid request body.' },
      { status: 400, headers: NO_STORE_HEADERS },
    )
  }

  const { kind, speechId, payload } = rawBody
  if (typeof speechId !== 'string' || !speechId.trim() || speechId.length > 100) {
    return NextResponse.json(
      { ok: false, error: 'Missing or invalid speechId.' },
      { status: 400, headers: NO_STORE_HEADERS },
    )
  }

  if (!isPlainObject(payload)) {
    return NextResponse.json(
      { ok: false, error: 'Missing or invalid payload.' },
      { status: 400, headers: NO_STORE_HEADERS },
    )
  }

  if (kind === 'audience_note') {
    for (const key of Object.keys(payload)) {
      if (!ALLOWED_AUDIENCE_KEYS.has(key)) {
        return NextResponse.json(
          { ok: false, error: `Unexpected field: ${key}` },
          { status: 400, headers: NO_STORE_HEADERS },
        )
      }
    }

    const res = await addAudienceNoteCore({
      speechId,
      note: typeof payload.note === 'string' ? payload.note : '',
      suggestion: asOptionalString(payload.suggestion),
      isAnonymous: Boolean(payload.is_anonymous),
    })

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, code: res.code, error: res.error },
        { status: statusFromCode(res.code), headers: NO_STORE_HEADERS },
      )
    }

    return NextResponse.json(
      { ok: true, deduplicated: Boolean(res.deduplicated) },
      { status: 200, headers: NO_STORE_HEADERS },
    )
  }

  if (kind === 'evaluation') {
    for (const key of Object.keys(payload)) {
      if (!ALLOWED_EVAL_KEYS.has(key)) {
        return NextResponse.json(
          { ok: false, error: `Unexpected field: ${key}` },
          { status: 400, headers: NO_STORE_HEADERS },
        )
      }
    }

    const res = await saveEvaluationCore({
      speechId,
      strengths: asOptionalString(payload.evaluation_strengths),
      improvements: asOptionalString(payload.evaluation_improvements),
      nextFocus: asOptionalString(payload.evaluation_next_focus),
      additionalNotes: asOptionalString(payload.feedback_notes),
      outcome: asOptionalString(payload.evaluation_outcome) ?? '',
      appliedAudienceConfirmed: asOptionalString(payload.applied_audience_confirmed) ?? '',
    })

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, code: res.code, error: res.error },
        { status: statusFromCode(res.code), headers: NO_STORE_HEADERS },
      )
    }

    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS })
  }

  return NextResponse.json(
    { ok: false, error: 'Unsupported sync mutation kind.' },
    { status: 400, headers: NO_STORE_HEADERS },
  )
}
