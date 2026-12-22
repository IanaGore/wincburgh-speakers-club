import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import { isInlinePreviewableMime } from '@/lib/speech-uploads'

const BUCKET = 'speech-attachments'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const attachmentId = id.trim()

  if (!attachmentId || !/^[0-9a-f-]{36}$/i.test(attachmentId)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // PostgreSQL RLS enforces private / evaluator / club visibility and speaker-only handwritten slips
  const { data: attachment, error } = await supabase
    .from('speech_attachments')
    .select('id, storage_path, file_name, mime_type')
    .eq('id', attachmentId)
    .maybeSingle()

  if (error || !attachment) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const wantsInline =
    request.nextUrl.searchParams.get('inline') === '1' &&
    isInlinePreviewableMime(attachment.mime_type)

  const admin = createServiceClient()
  const { data: signed, error: signError } = await admin.storage
    .from(BUCKET)
    .createSignedUrl(
      attachment.storage_path,
      60,
      wantsInline ? undefined : { download: attachment.file_name },
    )

  if (signError || !signed?.signedUrl) {
    console.error('Signed download URL error:', signError)
    return NextResponse.json({ error: 'Could not generate download link' }, { status: 500 })
  }

  const response = NextResponse.redirect(signed.signedUrl, { status: 302 })
  response.headers.set('Cache-Control', 'no-store, private')
  return response
}
