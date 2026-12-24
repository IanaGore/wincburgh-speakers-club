export const USAGE_SCOPES = ['portal', 'public'] as const
export type UsageScope = (typeof USAGE_SCOPES)[number]

export const USAGE_ACTOR_ROLES = ['member', 'admin', 'public'] as const
export type UsageActorRole = (typeof USAGE_ACTOR_ROLES)[number]

export const USAGE_SURFACES = [
  'installed_app',
  'mobile_web',
  'desktop_web',
  'in_app_browser',
] as const
export type UsageSurface = (typeof USAGE_SURFACES)[number]

export const USAGE_OS_VALUES = ['ios', 'android', 'desktop', 'other'] as const
export type UsageOs = (typeof USAGE_OS_VALUES)[number]

export const USAGE_REFERRERS = ['direct', 'search', 'social', 'other'] as const
export type UsageReferrer = (typeof USAGE_REFERRERS)[number]

export const PORTAL_SECTIONS = ['dashboard', 'speeches', 'resources', 'profile'] as const
export type PortalSection = (typeof PORTAL_SECTIONS)[number]

export const PUBLIC_PAGES = [
  'home',
  'about',
  'meetings',
  'news',
  'get-started',
  'join',
  'contact',
] as const
export type PublicPage = (typeof PUBLIC_PAGES)[number]

export const MAX_CLIENT_BATCH_SIZE = 25
export const MAX_EVENT_DELTA = 100

interface EventSpec {
  scope: UsageScope
  clientAllowed: boolean
  /** Map of allowed dimension_key -> allowed dimension_value list. Empty string key '' allows un-dimensioned total row. */
  allowedDimensions: Record<string, readonly string[]>
}

const NO_DIM: Record<string, readonly string[]> = { '': [''] }

export const USAGE_EVENT_SPECS = {
  // Server-only auth/friction events (client payloads MUST NOT submit these)
  login_success: {
    scope: 'portal',
    clientAllowed: false,
    allowedDimensions: NO_DIM,
  },
  login_failed: {
    scope: 'portal',
    clientAllowed: false,
    allowedDimensions: NO_DIM,
  },
  password_reset_requested: {
    scope: 'portal',
    clientAllowed: false,
    allowedDimensions: NO_DIM,
  },

  // Client-ingestable portal events
  portal_visit: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: {
      '': [''],
      surface: USAGE_SURFACES,
      os: USAGE_OS_VALUES,
    },
  },
  app_installed: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: {
      '': [''],
      os: USAGE_OS_VALUES,
    },
  },
  install_prompt_accepted: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  install_prompt_dismissed: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  install_banner_dismissed: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  portal_section_view: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: {
      section: PORTAL_SECTIONS,
    },
  },
  resource_guide_view: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  resource_pdf_open: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  resource_pdf_pin: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  video_guide_play: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  offline_shell_open: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  offline_draft_queued: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },
  offline_draft_synced: {
    scope: 'portal',
    clientAllowed: true,
    allowedDimensions: NO_DIM,
  },

  // Client-ingestable public website events
  public_visit: {
    scope: 'public',
    clientAllowed: true,
    allowedDimensions: {
      '': [''],
      surface: USAGE_SURFACES,
      os: USAGE_OS_VALUES,
      referrer: USAGE_REFERRERS,
    },
  },
  public_page_view: {
    scope: 'public',
    clientAllowed: true,
    allowedDimensions: {
      page: PUBLIC_PAGES,
    },
  },
} as const satisfies Record<string, EventSpec>

export type UsageEventType = keyof typeof USAGE_EVENT_SPECS

export interface ClientUsageEventInput {
  scope: UsageScope
  event_type: UsageEventType
  dimension_key?: string
  dimension_value?: string
  delta?: number
}

export interface ValidatedClientUsageEvent {
  scope: UsageScope
  event_type: UsageEventType
  dimension_key: string
  dimension_value: string
  delta: number
}

export interface ServerUsageEvent {
  day?: string
  scope: UsageScope
  actor_role: UsageActorRole
  event_type: UsageEventType
  dimension_key?: string
  dimension_value?: string
  delta?: number
}

export interface UsageDailyStatRow {
  day: string
  scope: UsageScope
  actor_role: UsageActorRole
  event_type: string
  dimension_key: string
  dimension_value: string
  count: number
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidEventType(value: string): value is UsageEventType {
  return Object.prototype.hasOwnProperty.call(USAGE_EVENT_SPECS, value)
}

function isValidUtcDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

export function validateSingleEvent(
  raw: unknown,
  options: { allowServerOnly: boolean },
): ValidationResult<ValidatedClientUsageEvent> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Each event must be an object' }
  }

  const scope = raw.scope
  const eventType = raw.event_type
  if (typeof scope !== 'string' || !USAGE_SCOPES.includes(scope as UsageScope)) {
    return { ok: false, error: 'Invalid scope' }
  }
  if (typeof eventType !== 'string' || !isValidEventType(eventType)) {
    return { ok: false, error: 'Unknown event_type' }
  }

  const spec: EventSpec = USAGE_EVENT_SPECS[eventType]
  if (spec.scope !== scope) {
    return { ok: false, error: 'event_type does not belong to scope' }
  }
  if (!options.allowServerOnly && !spec.clientAllowed) {
    return { ok: false, error: 'event_type is not allowed from clients' }
  }

  const dimKey = raw.dimension_key === undefined ? '' : raw.dimension_key
  const dimVal = raw.dimension_value === undefined ? '' : raw.dimension_value

  if (typeof dimKey !== 'string' || typeof dimVal !== 'string') {
    return { ok: false, error: 'dimension_key and dimension_value must be strings' }
  }
  if (dimKey.length > 32 || dimVal.length > 64) {
    return { ok: false, error: 'Dimension value exceeds max length' }
  }

  const allowedValues = Object.prototype.hasOwnProperty.call(spec.allowedDimensions, dimKey)
    ? spec.allowedDimensions[dimKey]
    : undefined
  if (!allowedValues || !allowedValues.includes(dimVal)) {
    return { ok: false, error: 'Invalid dimension for event_type' }
  }

  let delta = 1
  if (raw.delta !== undefined) {
    if (
      typeof raw.delta !== 'number' ||
      !Number.isInteger(raw.delta) ||
      raw.delta < 1 ||
      raw.delta > MAX_EVENT_DELTA
    ) {
      return { ok: false, error: `delta must be an integer between 1 and ${MAX_EVENT_DELTA}` }
    }
    delta = raw.delta
  }

  return {
    ok: true,
    data: {
      scope: scope as UsageScope,
      event_type: eventType,
      dimension_key: dimKey,
      dimension_value: dimVal,
      delta,
    },
  }
}

/**
 * Strictly validates a client ingestion payload and strips any extra fields
 * (including any spoofed `actor_role`).
 */
export function validateClientUsageBatch(
  body: unknown,
): ValidationResult<ValidatedClientUsageEvent[]> {
  if (!isRecord(body) || !Array.isArray(body.events)) {
    return { ok: false, error: 'Expected { events: [...] }' }
  }
  if (body.events.length === 0) {
    return { ok: false, error: 'events array must not be empty' }
  }
  if (body.events.length > MAX_CLIENT_BATCH_SIZE) {
    return { ok: false, error: `Too many events (max ${MAX_CLIENT_BATCH_SIZE})` }
  }

  const validated: ValidatedClientUsageEvent[] = []
  for (const raw of body.events) {
    const res = validateSingleEvent(raw, { allowServerOnly: false })
    if (!res.ok) return res
    validated.push(res.data)
  }

  return { ok: true, data: validated }
}

export function validateServerUsageEvent(
  event: ServerUsageEvent,
): ValidationResult<Required<ServerUsageEvent>> {
  if (!USAGE_ACTOR_ROLES.includes(event.actor_role)) {
    return { ok: false, error: 'Invalid actor_role' }
  }
  if (event.day !== undefined && !isValidUtcDay(event.day)) {
    return { ok: false, error: 'Invalid UTC day format' }
  }
  const base = validateSingleEvent(event, { allowServerOnly: true })
  if (!base.ok) return base

  return {
    ok: true,
    data: {
      day: event.day ?? new Date().toISOString().slice(0, 10),
      scope: base.data.scope,
      actor_role: event.actor_role,
      event_type: base.data.event_type,
      dimension_key: base.data.dimension_key,
      dimension_value: base.data.dimension_value,
      delta: base.data.delta,
    },
  }
}

export function normalizePublicPathname(pathname: string): PublicPage | null {
  const clean = pathname.split('?')[0]?.split('#')[0] ?? ''
  const trimmed = clean.length > 1 && clean.endsWith('/') ? clean.slice(0, -1) : clean

  if (trimmed === '/') return 'home'
  if (trimmed === '/about') return 'about'
  if (trimmed === '/meetings' || trimmed.startsWith('/meetings/')) return 'meetings'
  if (trimmed === '/news' || trimmed.startsWith('/news/')) return 'news'
  if (trimmed === '/get-started') return 'get-started'
  if (trimmed === '/join') return 'join'
  if (trimmed === '/contact') return 'contact'
  return null
}

export function normalizePortalSection(pathname: string): PortalSection | null {
  const clean = pathname.split('?')[0]?.split('#')[0] ?? ''
  if (clean === '/member/dashboard' || clean.startsWith('/member/dashboard/')) {
    return 'dashboard'
  }
  if (clean === '/member/speeches' || clean.startsWith('/member/speeches/')) {
    return 'speeches'
  }
  if (clean === '/member/resources' || clean.startsWith('/member/resources/')) {
    return 'resources'
  }
  if (clean === '/member/profile' || clean.startsWith('/member/profile/')) {
    return 'profile'
  }
  return null
}

export function isRoleResourceGuidePath(pathname: string): boolean {
  const clean = pathname.split('?')[0]?.split('#')[0] ?? ''
  const match = clean.match(/^\/member\/resources\/([^/]+)\/?$/)
  if (!match) return false
  return match[1] !== 'guide'
}
