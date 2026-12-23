import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  checkAdmin: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock('@/utils/supabase/auth-helpers', () => ({ checkAdmin: mocks.checkAdmin }))
vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))

import { togglePublished } from './actions'

describe('admin resources togglePublished', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.checkAdmin.mockResolvedValue(undefined)
  })

  it('atomically saves title and body when publishing', async () => {
    const eqSpy = vi.fn().mockResolvedValue({ error: null })
    const updateSpy = vi.fn(() => ({ eq: eqSpy }))
    mocks.createClient.mockResolvedValueOnce({
      from: vi.fn(() => ({ update: updateSpy })),
    })

    await togglePublished(
      'res-f3',
      true,
      'F3 - Speaking with Conviction Evaluation Form',
      'Guidance notes',
    )

    expect(mocks.checkAdmin).toHaveBeenCalledTimes(1)
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        is_published: true,
        title: 'F3 - Speaking with Conviction Evaluation Form',
        body: 'Guidance notes',
        updated_at: expect.any(String),
      }),
    )
    expect(eqSpy).toHaveBeenCalledWith('id', 'res-f3')
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/resources', 'layout')
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/resources', 'layout')
  })

  it('remains backward-compatible when title and body are omitted', async () => {
    const eqSpy = vi.fn().mockResolvedValue({ error: null })
    const updateSpy = vi.fn<(payload: Record<string, unknown>) => { eq: typeof eqSpy }>(() => ({
      eq: eqSpy,
    }))
    mocks.createClient.mockResolvedValueOnce({
      from: vi.fn(() => ({ update: updateSpy })),
    })

    await togglePublished('res-f3', false)

    expect(updateSpy).toHaveBeenCalledTimes(1)
    const payload = updateSpy.mock.calls[0][0]
    expect(payload.is_published).toBe(false)
    expect(payload.updated_at).toEqual(expect.any(String))
    expect('title' in payload).toBe(false)
    expect('body' in payload).toBe(false)
    expect(eqSpy).toHaveBeenCalledWith('id', 'res-f3')
  })
})
