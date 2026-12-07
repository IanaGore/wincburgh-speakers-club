import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))

import {
  addAudienceNote,
  saveEvaluation,
  savePrivateNotes,
  updatePathwayProgress,
  updateSpeech,
} from './actions'

function makeFormData(entries: Record<string, string>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) {
    fd.set(k, v)
  }
  return fd
}

describe('speeches server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('updateSpeech', () => {
    it('rejects unauthenticated requests', async () => {
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
      })

      const res = await updateSpeech(
        makeFormData({
          speech_id: 'sp-1',
          title: 'Updated Title',
          speech_date: '2026-10-01',
        }),
      )

      expect(res).toEqual({ error: 'You must be signed in to edit a speech.' })
    })

    it('rejects impossible dates and self-evaluation', async () => {
      mocks.createClient.mockResolvedValue({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
      })

      expect(
        await updateSpeech(
          makeFormData({
            speech_id: 'sp-1',
            title: 'Title',
            speech_date: '2026-02-31',
          }),
        ),
      ).toEqual({ error: 'Please enter a valid speech date.' })

      expect(
        await updateSpeech(
          makeFormData({
            speech_id: 'sp-1',
            title: 'Title',
            speech_date: '2026-10-01',
            evaluator_id: 'u1',
          }),
        ),
      ).toEqual({ error: 'You cannot assign yourself as evaluator.' })
    })

    it('blocks changing evaluator once evaluation feedback has been submitted', async () => {
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'sp-1',
                    member_id: 'u1',
                    meeting_id: null,
                    meeting_assignment_id: null,
                    title: 'Old Title',
                    pathway: 'F1',
                    speech_date: '2026-10-01',
                    evaluator_id: 'eval-1',
                    feedback_notes: 'Great opening!',
                    evaluated_at: '2026-10-02T10:00:00Z',
                    status: 'delivered',
                    evaluation_outcome: null,
                  },
                  error: null,
                }),
              })),
            })),
          })),
        })),
      })

      const res = await updateSpeech(
        makeFormData({
          speech_id: 'sp-1',
          title: 'New Title',
          speech_date: '2026-10-01',
          evaluator_id: 'eval-2',
        }),
      )

      expect(res).toEqual({
        error: 'Evaluator cannot be changed after feedback has been submitted.',
      })
    })

    it('updates speech, syncs linked meeting_assignment, and updates matching pathway title', async () => {
      const speechesUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const speechesUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: speechesUpdateFinalEq })),
      }))
      const assignmentUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const assignmentUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: assignmentUpdateFinalEq })),
      }))
      const progressUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const progressUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: progressUpdateFinalEq })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    single: vi.fn().mockResolvedValue({
                      data: {
                        id: 'sp-1',
                        member_id: 'u1',
                        meeting_id: 'm1',
                        meeting_assignment_id: 'a1',
                        title: 'Old Title',
                        pathway: 'F2',
                        speech_date: '2026-10-01',
                        evaluator_id: null,
                        feedback_notes: null,
                        evaluated_at: null,
                        status: 'delivered',
                        evaluation_outcome: null,
                      },
                      error: null,
                    }),
                  })),
                })),
              })),
              update: speechesUpdateSpy,
            }
          }
          if (table === 'meeting_assignments') {
            return { update: assignmentUpdateSpy }
          }
          if (table === 'speech_pathway_progress') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: { completed: true, speech_title: 'Old Title' },
                    }),
                  })),
                })),
              })),
              update: progressUpdateSpy,
            }
          }
          return {}
        }),
      })

      const res = await updateSpeech(
        makeFormData({
          speech_id: 'sp-1',
          title: 'Revised Speech',
          speech_date: '2026-10-05',
          pathway: 'f2',
          target_length: '6 - 8 minutes',
          actual_length: '6m 50s',
          chair_intro: 'Focus on speech structure',
          evaluator_id: 'eval-1',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(speechesUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Revised Speech',
          speech_date: '2026-10-05',
          pathway: 'F2',
          target_length: '6 - 8 minutes',
          actual_length: '6m 50s',
          chair_intro: 'Focus on speech structure',
          evaluator_id: 'eval-1',
          status: 'delivered',
        }),
      )
      expect(assignmentUpdateSpy).toHaveBeenCalledWith({
        speech_title: 'Revised Speech',
        speech_level: 'F2',
        speech_length: '6 - 8 minutes',
      })
      expect(progressUpdateSpy).toHaveBeenCalledWith({
        speech_title: 'Revised Speech',
        completed_at: '2026-10-05',
      })
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/speeches')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/dashboard')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/meetings/m1/summary')
    })

    it('allows editing an undated historical speech with an empty date', async () => {
      const speechesUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const speechesUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: speechesUpdateFinalEq })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    single: vi.fn().mockResolvedValue({
                      data: {
                        id: 'sp-undated',
                        member_id: 'u1',
                        meeting_id: null,
                        meeting_assignment_id: null,
                        title: 'Old Title',
                        pathway: 'F1',
                        speech_date: null,
                        evaluator_id: null,
                        feedback_notes: null,
                        evaluated_at: null,
                        status: 'delivered',
                        evaluation_outcome: null,
                      },
                      error: null,
                    }),
                  })),
                })),
              })),
              update: speechesUpdateSpy,
            }
          }
          if (table === 'speech_pathway_progress') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: { completed: true, speech_title: 'Old Title' },
                    }),
                  })),
                })),
              })),
              update: vi.fn(() => ({
                eq: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })),
              })),
            }
          }
          return {}
        }),
      })

      const res = await updateSpeech(
        makeFormData({
          speech_id: 'sp-undated',
          title: 'Better Undated Title',
          speech_date: '',
          pathway: 'F1',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(speechesUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Better Undated Title',
          speech_date: null,
          status: 'delivered',
        }),
      )
    })

    it('preserves passed status and syncs whitespace-trimmed A1 title back to pathway progress', async () => {
      const speechesUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const speechesUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: speechesUpdateFinalEq })),
      }))
      const progressUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const progressUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: progressUpdateFinalEq })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    single: vi.fn().mockResolvedValue({
                      data: {
                        id: 'sp-a1',
                        member_id: 'u1',
                        meeting_id: null,
                        meeting_assignment_id: null,
                        title: 'The day trip',
                        pathway: 'A1',
                        speech_date: '2026-11-11',
                        evaluator_id: null,
                        feedback_notes: null,
                        evaluated_at: null,
                        status: 'passed',
                        evaluation_outcome: null,
                      },
                      error: null,
                    }),
                  })),
                })),
              })),
              update: speechesUpdateSpy,
            }
          }
          if (table === 'speech_pathway_progress') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: { completed: true, speech_title: 'The day trip ' },
                    }),
                  })),
                })),
              })),
              update: progressUpdateSpy,
            }
          }
          return {}
        }),
      })

      const res = await updateSpeech(
        makeFormData({
          speech_id: 'sp-a1',
          title: 'The Day Trip (Revised)',
          speech_date: '2026-11-11',
          pathway: 'A1',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(speechesUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'The Day Trip (Revised)',
          status: 'passed',
        }),
      )
      expect(progressUpdateSpy).toHaveBeenCalledWith({
        speech_title: 'The Day Trip (Revised)',
        completed_at: '2026-11-11',
      })
    })
  })

  describe('savePrivateNotes', () => {
    it('upserts private notes only for owned speeches', async () => {
      const upsertSpy = vi.fn().mockResolvedValue({ error: null })
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    single: vi.fn().mockResolvedValue({ data: { id: 'sp-1' } }),
                  })),
                })),
              })),
            }
          }
          if (table === 'speech_private_notes') {
            return { upsert: upsertSpy }
          }
          return {}
        }),
      })

      const res = await savePrivateNotes(
        makeFormData({
          speech_id: 'sp-1',
          focus_goal: 'Use the pause',
          prep_notes: 'Opening hook about sailing',
          reflection_notes: 'Pacing felt steady',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          speech_id: 'sp-1',
          member_id: 'u1',
          focus_goal: 'Use the pause',
          prep_notes: 'Opening hook about sailing',
          reflection_notes: 'Pacing felt steady',
        }),
        { onConflict: 'speech_id' },
      )
    })
  })

  describe('saveEvaluation', () => {
    it('saves structured E.E.C. evaluation and maps Passed / Try again status', async () => {
      const updateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const updateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: updateFinalEq })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'eval-1' } } }) },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'sp-1',
                    member_id: 'speaker-1',
                    evaluator_id: 'eval-1',
                    status: 'delivered',
                  },
                  error: null,
                }),
              })),
            })),
          })),
          update: updateSpy,
        })),
      })

      const res = await saveEvaluation(
        makeFormData({
          speech_id: 'sp-1',
          evaluation_strengths: 'Strong story arc',
          evaluation_improvements: 'Slow down the punchline',
          evaluation_next_focus: 'A4 — audience interaction',
          evaluation_outcome: 'passed',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          evaluation_strengths: 'Strong story arc',
          evaluation_improvements: 'Slow down the punchline',
          evaluation_next_focus: 'A4 — audience interaction',
          evaluation_outcome: 'passed',
          status: 'passed',
        }),
      )
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/dashboard')
    })
  })

  describe('addAudienceNote', () => {
    it('blocks leaving an audience feedback slip on your own speech', async () => {
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'sp-1', member_id: 'u1' },
                error: null,
              }),
            })),
          })),
        })),
      })

      const res = await addAudienceNote(
        makeFormData({
          speech_id: 'sp-1',
          note: 'Loved the opening!',
        }),
      )

      expect(res).toEqual({
        error: 'Use Private Prep & Reflection for notes on your own speech.',
      })
    })
  })

  describe('updatePathwayProgress', () => {
    it('rejects invalid codes and dates, and inserts a speech when none matches', async () => {
      const upsertSpy = vi.fn().mockResolvedValue({ error: null })
      const speechInsertSpy = vi.fn().mockResolvedValue({ error: null })

      mocks.createClient.mockResolvedValue({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speech_pathway_progress') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({ data: null }),
                  })),
                })),
              })),
              upsert: upsertSpy,
            }
          }
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  ilike: vi.fn(() => ({
                    order: vi.fn(() => ({
                      order: vi.fn().mockResolvedValue({ data: [] }),
                    })),
                  })),
                })),
              })),
              insert: speechInsertSpy,
            }
          }
          return {}
        }),
      })

      expect(
        await updatePathwayProgress(
          makeFormData({ pathwayCode: 'Z9', speechTitle: 'Test' }),
        ),
      ).toEqual({ error: 'Invalid ASC pathway code.' })

      expect(
        await updatePathwayProgress(
          makeFormData({ pathwayCode: 'F1', completedAt: '2026-02-31' }),
        ),
      ).toEqual({ error: 'Please enter a valid completion date.' })

      expect(
        await updatePathwayProgress(
          makeFormData({
            pathwayCode: 'f1',
            speechTitle: 'Ice Breaker Talk',
            completedAt: '2025-11-10',
          }),
        ),
      ).toEqual({ ok: true })
      expect(upsertSpy).toHaveBeenCalledWith(
        {
          member_id: 'u1',
          pathway_code: 'F1',
          completed: true,
          completed_at: '2025-11-10',
          speech_title: 'Ice Breaker Talk',
        },
        { onConflict: 'member_id,pathway_code' },
      )
      expect(speechInsertSpy).toHaveBeenCalledWith({
        member_id: 'u1',
        title: 'Ice Breaker Talk',
        pathway: 'F1',
        speech_date: '2025-11-10',
        status: 'delivered',
      })

      expect(
        await updatePathwayProgress(
          makeFormData({
            pathwayCode: 'A1',
            speechTitle: 'Word Pictures',
            completedAt: '2026-01-15',
          }),
        ),
      ).toEqual({ ok: true })
      expect(speechInsertSpy).toHaveBeenCalledWith({
        member_id: 'u1',
        title: 'Word Pictures',
        pathway: 'A1',
        speech_date: '2026-01-15',
        status: 'passed',
      })
    })

    it('updates an existing matching speech instead of inserting a duplicate', async () => {
      const upsertSpy = vi.fn().mockResolvedValue({ error: null })
      const speechInsertSpy = vi.fn()
      const speechUpdateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const speechUpdateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({ eq: speechUpdateFinalEq })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speech_pathway_progress') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: { speech_title: 'Draft F1 Title' },
                    }),
                  })),
                })),
              })),
              upsert: upsertSpy,
            }
          }
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  ilike: vi.fn(() => ({
                    order: vi.fn(() => ({
                      order: vi.fn().mockResolvedValue({
                        data: [
                          {
                            id: 'sp-f1',
                            title: 'Draft F1 Title',
                            speech_date: null,
                            meeting_assignment_id: null,
                          },
                        ],
                      }),
                    })),
                  })),
                })),
              })),
              update: speechUpdateSpy,
              insert: speechInsertSpy,
            }
          }
          return {}
        }),
      })

      const res = await updatePathwayProgress(
        makeFormData({
          pathwayCode: 'F1',
          speechTitle: 'How I came to be standing here',
          completedAt: '2021-10-13',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(speechInsertSpy).not.toHaveBeenCalled()
      expect(speechUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'How I came to be standing here',
          speech_date: '2021-10-13',
        }),
      )
    })
  })
})
