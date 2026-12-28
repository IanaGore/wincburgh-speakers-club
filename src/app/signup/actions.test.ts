import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  sendRsvpConfirmation: vi.fn(),
}))

vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/email', () => ({ sendRsvpConfirmation: mocks.sendRsvpConfirmation }))

import { submitSignup } from './actions'

function createSupabaseMock() {
  const insert = vi.fn().mockResolvedValue({ error: null })
  return {
    client: {
      from: vi.fn((table: string) => {
        if (table === 'site_settings') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { venue_name: 'Winchburgh Community Centre', meeting_time: '7:00pm' },
                }),
              })),
            })),
          }
        }
        if (table === 'signups') {
          return { insert }
        }
        throw new Error(`Unexpected table: ${table}`)
      }),
    },
    insert,
  }
}

describe('submitSignup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('allows simplified RSVP with only firstName and email', async () => {
    const mock = createSupabaseMock()
    mocks.createClient.mockResolvedValue(mock.client)
    mocks.sendRsvpConfirmation.mockResolvedValue(undefined)

    const res = await submitSignup({
      firstName: 'Sam',
      email: 'Sam@Visitor.UK',
    })

    expect(res).toEqual({ success: true })
    expect(mock.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        first_name: 'Sam',
        email: 'sam@visitor.uk',
        experience: null,
        hopes: [],
        meeting_id: null,
        source: 'rsvp',
        status: 'pending',
      }),
    )
    expect(mocks.sendRsvpConfirmation).toHaveBeenCalledWith(
      'sam@visitor.uk',
      'Sam',
      'an upcoming meeting',
      'Winchburgh Community Centre at 7:00pm',
    )
  })

  it('rejects invalid experience value when provided', async () => {
    await expect(
      submitSignup({
        firstName: 'Sam',
        email: 'sam@visitor.uk',
        experience: 'expert' as 'lots',
      }),
    ).rejects.toThrow('Invalid experience value')
  })
})
