import { describe, expect, it } from 'vitest'
import {
  isRoleResourceGuidePath,
  normalizePortalSection,
  normalizePublicPathname,
  validateClientUsageBatch,
  validateServerUsageEvent,
} from '../schema'

describe('usage schema validation', () => {
  it('accepts valid client portal and public events and strips extra fields', () => {
    const res = validateClientUsageBatch({
      events: [
        {
          scope: 'portal',
          actor_role: 'admin', // spoofed — must be stripped
          user_id: 'secret-id', // PII — must be stripped
          event_type: 'portal_visit',
          dimension_key: 'surface',
          dimension_value: 'installed_app',
        },
        {
          scope: 'public',
          event_type: 'public_page_view',
          dimension_key: 'page',
          dimension_value: 'get-started',
          delta: 2,
        },
      ],
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data).toEqual([
      {
        scope: 'portal',
        event_type: 'portal_visit',
        dimension_key: 'surface',
        dimension_value: 'installed_app',
        delta: 1,
      },
      {
        scope: 'public',
        event_type: 'public_page_view',
        dimension_key: 'page',
        dimension_value: 'get-started',
        delta: 2,
      },
    ])
  })

  it('rejects server-only auth events from client payloads', () => {
    for (const event_type of ['login_success', 'login_failed', 'password_reset_requested']) {
      const res = validateClientUsageBatch({
        events: [{ scope: 'portal', event_type }],
      })
      expect(res.ok).toBe(false)
    }
  })

  it('allows server-only auth events through validateServerUsageEvent', () => {
    const res = validateServerUsageEvent({
      day: '2026-12-24',
      scope: 'portal',
      actor_role: 'member',
      event_type: 'login_success',
    })
    expect(res.ok).toBe(true)
  })

  it('rejects unknown events, scope mismatches, arbitrary dimensions, and bad deltas', () => {
    expect(
      validateClientUsageBatch({
        events: [{ scope: 'portal', event_type: 'evil_event' }],
      }).ok,
    ).toBe(false)

    expect(
      validateClientUsageBatch({
        events: [{ scope: 'public', event_type: 'portal_visit' }],
      }).ok,
    ).toBe(false)

    expect(
      validateClientUsageBatch({
        events: [
          {
            scope: 'public',
            event_type: 'public_page_view',
            dimension_key: 'page',
            dimension_value: '/member/speeches/12345',
          },
        ],
      }).ok,
    ).toBe(false)

    expect(
      validateClientUsageBatch({
        events: [
          {
            scope: 'portal',
            event_type: 'portal_section_view',
            dimension_key: 'speech_id',
            dimension_value: 'abc-123',
          },
        ],
      }).ok,
    ).toBe(false)

    expect(
      validateClientUsageBatch({
        events: [{ scope: 'portal', event_type: 'offline_draft_synced', delta: 0 }],
      }).ok,
    ).toBe(false)

    expect(
      validateClientUsageBatch({
        events: [{ scope: 'portal', event_type: 'offline_draft_synced', delta: 101 }],
      }).ok,
    ).toBe(false)

    expect(
      validateClientUsageBatch({
        events: [{ scope: 'portal', event_type: 'offline_draft_synced', delta: 1.5 }],
      }).ok,
    ).toBe(false)
  })

  it('rejects empty and oversized batches', () => {
    expect(validateClientUsageBatch({ events: [] }).ok).toBe(false)
    expect(
      validateClientUsageBatch({
        events: Array.from({ length: 26 }, () => ({
          scope: 'portal',
          event_type: 'resource_pdf_open',
        })),
      }).ok,
    ).toBe(false)
  })

  it('normalizes public pathnames, portal sections, and role resource guides', () => {
    expect(normalizePublicPathname('/')).toBe('home')
    expect(normalizePublicPathname('/about/')).toBe('about')
    expect(normalizePublicPathname('/meetings/123')).toBe('meetings')
    expect(normalizePublicPathname('/news/club-night')).toBe('news')
    expect(normalizePublicPathname('/get-started')).toBe('get-started')
    expect(normalizePublicPathname('/join')).toBe('join')
    expect(normalizePublicPathname('/contact')).toBe('contact')
    expect(normalizePublicPathname('/member/dashboard')).toBeNull()
    expect(normalizePublicPathname('/admin/usage')).toBeNull()

    expect(normalizePortalSection('/member/dashboard')).toBe('dashboard')
    expect(normalizePortalSection('/member/speeches/abc')).toBe('speeches')
    expect(normalizePortalSection('/member/resources/guide')).toBe('resources')
    expect(normalizePortalSection('/member/profile')).toBe('profile')
    expect(normalizePortalSection('/admin/meetings')).toBeNull()

    expect(isRoleResourceGuidePath('/member/resources/toastmaster')).toBe(true)
    expect(isRoleResourceGuidePath('/member/resources/timer/')).toBe(true)
    expect(isRoleResourceGuidePath('/member/resources/guide')).toBe(false)
    expect(isRoleResourceGuidePath('/member/resources')).toBe(false)
  })
})
