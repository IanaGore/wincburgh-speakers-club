import { createClient as createAdminClient } from '@supabase/supabase-js'
import './PhotoSlot.css'

export interface PrefetchedMedia {
  storage_path: string
  alt_text: string | null
}

interface PhotoSlotProps {
  width?: number | string
  height?: number | string
  label?: string
  className?: string
  style?: React.CSSProperties
  mediaKey?: string
  priority?: boolean
  imgWidth?: number
  imgHeight?: number
  prefetchedMedia?: PrefetchedMedia | null
}

export default async function PhotoSlot({
  width = '100%',
  height = 200,
  label = 'photo',
  className = '',
  style,
  mediaKey,
  priority = false,
  imgWidth,
  imgHeight,
  prefetchedMedia,
}: PhotoSlotProps) {
  let mediaData: PrefetchedMedia | null = prefetchedMedia ?? null

  if (mediaKey && prefetchedMedia === undefined) {
    // Service role bypasses RLS — safe because media table contains only public image metadata
    const admin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    )
    const { data } = await admin
      .from('media')
      .select('storage_path, alt_text')
      .eq('key', mediaKey)
      .single()

    mediaData = data ?? null
  }

  if (mediaData) {
    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/site-media/${mediaData.storage_path}`
    const resolvedWidth = imgWidth ?? (typeof width === 'number' ? width : undefined)
    const resolvedHeight = imgHeight ?? (typeof height === 'number' ? height : undefined)
    return (
      <div className={`photo-slot ${className}`} style={{ width, height, ...style }}>
        <img
          src={url}
          alt={mediaData.alt_text ?? label}
          width={resolvedWidth}
          height={resolvedHeight}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </div>
    )
  }

  return (
    <div
      className={`photo-slot ${className}`}
      style={{ width, height, ...style }}
    >
      <span className="photo-slot__label">{label}</span>
    </div>
  )
}
