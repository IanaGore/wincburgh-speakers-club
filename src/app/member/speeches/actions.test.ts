import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
  sendSpeechFeedbackNotification: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/utils/supabase/service', () => ({ createServiceClient: mocks.createServiceClient }))
vi.mock('@/lib/email', () => ({
  sendSpeechFeedbackNotification: mocks.sendSpeechFeedbackNotification,
}))

import {
  addAudienceNote,
  createAttachmentUploadUrl,
  saveEvaluation,
  savePrivateNotes,
  saveSpeechMaterials,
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
        }),
        { onConflict: 'speech_id' },
      )
    })
  })

  describe('saveSpeechMaterials', () => {
    it('rejects non-https external URLs and invalid visibility values', async () => {
      mocks.createClient.mockResolvedValue({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
      })

      expect(
        await saveSpeechMaterials(
          makeFormData({
            speech_id: 'sp-1',
            visibility: 'public_internet',
          }),
        ),
      ).toEqual({ error: 'Invalid sharing setting.' })

      expect(
        await saveSpeechMaterials(
          makeFormData({
            speech_id: 'sp-1',
            visibility: 'private',
            external_url: 'javascript:alert(1)',
          }),
        ),
      ).toEqual({ error: 'For safety, links must start with https://.' })
    })

    it('upserts valid materials with default or selected visibility', async () => {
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
          if (table === 'speech_materials') {
            return { upsert: upsertSpy }
          }
          return {}
        }),
      })

      const res = await saveSpeechMaterials(
        makeFormData({
          speech_id: 'sp-1',
          visibility: 'evaluator',
          script_text: 'Hello everyone...',
          external_url: 'https://youtu.be/test123',
          external_label: 'Practice run',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          speech_id: 'sp-1',
          member_id: 'u1',
          visibility: 'evaluator',
          script_text: 'Hello everyone...',
          external_url: 'https://youtu.be/test123',
          external_label: 'Practice run',
        }),
        { onConflict: 'speech_id' },
      )
    })
  })

  describe('createAttachmentUploadUrl', () => {
    it('rejects unsupported file types before touching storage', async () => {
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
      })

      const res = await createAttachmentUploadUrl({
        speechId: 'sp-1',
        kind: 'speech_file',
        fileName: 'malware.exe',
        mimeType: 'application/x-msdownload',
        sizeBytes: 1024,
      })

      expect(res.ok).toBeUndefined()
      expect(res.error).toContain('Unsupported file type')
      expect(mocks.createServiceClient).not.toHaveBeenCalled()
    })

    it('creates a signed upload URL scoped under user/speech/kind for valid files', async () => {
      const createSignedUploadUrl = vi.fn().mockResolvedValue({
        data: { token: 'tok-1', signedUrl: 'https://storage.example/upload' },
        error: null,
      })
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: { id: 'sp-1' } }),
              })),
            })),
          })),
        })),
      })
      mocks.createServiceClient.mockReturnValueOnce({
        storage: { from: vi.fn(() => ({ createSignedUploadUrl })) },
      })

      const res = await createAttachmentUploadUrl({
        speechId: 'sp-1',
        kind: 'speech_file',
        fileName: 'slides.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        sizeBytes: 50000,
      })

      expect(res.ok).toBe(true)
      expect(res.storagePath).toMatch(/^u1\/sp-1\/speech_file\/.+-slides\.pptx$/)
    })
  })

  describe('saveEvaluation', () => {
    it('upserts into speaker-private speech_evaluations table and supports Diploma outcomes', async () => {
      const evalUpsertSpy = vi.fn().mockResolvedValue({ error: null })
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'eval-1' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    single: vi.fn().mockResolvedValue({
                      data: {
                        id: 'sp-dm3',
                        member_id: 'speaker-1',
                        evaluator_id: 'eval-1',
                        title: 'Slides That Sing',
                        pathway: 'DM3',
                        status: 'delivered',
                      },
                      error: null,
                    }),
                  })),
                })),
              })),
            }
          }
          if (table === 'speech_evaluations') {
            return { upsert: evalUpsertSpy }
          }
          if (table === 'profiles') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: { full_name: 'David' } }),
                })),
              })),
            }
          }
          return {}
        }),
      })
      mocks.createServiceClient.mockReturnValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  full_name: 'Priya',
                  contact_email: 'priya@club.test',
                  notify_speech_feedback: true,
                },
              }),
            })),
          })),
        })),
      })

      const res = await saveEvaluation(
        makeFormData({
          speech_id: 'sp-dm3',
          evaluation_strengths: 'Clear visual aids',
          evaluation_improvements: 'Face the room when clicking next slide',
          evaluation_next_focus: 'DO4 — speaking without notes',
          evaluation_outcome: 'passed',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(evalUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          speech_id: 'sp-dm3',
          evaluator_id: 'eval-1',
          strengths: 'Clear visual aids',
          improvements: 'Face the room when clicking next slide',
          next_focus: 'DO4 — speaking without notes',
          outcome: 'passed',
          speaker_seen_at: null,
        }),
        { onConflict: 'speech_id' },
      )
      expect(mocks.sendSpeechFeedbackNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'priya@club.test',
          feedbackType: 'evaluation',
          authorLabel: 'David',
        }),
      )
    })
  })

  describe('addAudienceNote', () => {
    it('blocks leaving an audience note on your own speech', async () => {
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: 'sp-1', member_id: 'u1', title: 'Own Speech' },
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

    it('stores optional suggestion and masks anonymous author in email notification', async () => {
      const insertSpy = vi.fn().mockResolvedValue({ error: null })
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'david' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'sp-2', member_id: 'margaret', title: 'Garden Tales' },
                    error: null,
                  }),
                })),
              })),
            }
          }
          if (table === 'speech_audience_notes') {
            const chain: Record<string, unknown> = {
              insert: insertSpy,
              select: vi.fn(() => chain),
              eq: vi.fn(() => chain),
              is: vi.fn(() => chain),
              gte: vi.fn(() => chain),
              limit: vi.fn(() => chain),
              maybeSingle: vi.fn().mockResolvedValue({ data: null }),
            }
            return chain
          }
          return {}
        }),
      })
      mocks.createServiceClient.mockReturnValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  full_name: 'Margaret',
                  contact_email: 'margaret@club.test',
                  notify_speech_feedback: true,
                },
              }),
            })),
          })),
        })),
      })

      const res = await addAudienceNote(
        makeFormData({
          speech_id: 'sp-2',
          note: 'So warm and engaging!',
          suggestion: 'Pause slightly after the joke.',
          is_anonymous: 'true',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          speech_id: 'sp-2',
          author_id: 'david',
          note: 'So warm and engaging!',
          suggestion: 'Pause slightly after the joke.',
          is_anonymous: true,
          speaker_seen_at: null,
        }),
      )
      expect(mocks.sendSpeechFeedbackNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          authorLabel: 'A club member',
          feedbackType: 'audience_note',
        }),
      )
    })

    it('deduplicates identical audience notes within 24 hours without double-inserting or emailing', async () => {
      const insertSpy = vi.fn().mockResolvedValue({ error: null })
      mocks.createClient.mockResolvedValueOnce({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'david' } } }) },
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'sp-2', member_id: 'margaret', title: 'Garden Tales' },
                    error: null,
                  }),
                })),
              })),
            }
          }
          if (table === 'speech_audience_notes') {
            const chain: Record<string, unknown> = {
              insert: insertSpy,
              select: vi.fn(() => chain),
              eq: vi.fn(() => chain),
              is: vi.fn(() => chain),
              gte: vi.fn(() => chain),
              limit: vi.fn(() => chain),
              maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'existing-note-1' } }),
            }
            return chain
          }
          return {}
        }),
      })

      const res = await addAudienceNote(
        makeFormData({
          speech_id: 'sp-2',
          note: 'So warm and engaging!',
          suggestion: 'Pause slightly after the joke.',
          is_anonymous: 'true',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(insertSpy).not.toHaveBeenCalled()
      expect(mocks.sendSpeechFeedbackNotification).not.toHaveBeenCalled()
    })
  })

  describe('updatePathwayProgress', () => {
    it('accepts Diploma and Applied Public Speaking codes', async () => {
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
          makeFormData({
            pathwayCode: 'dm1',
            speechTitle: 'Quick On My Feet',
            completedAt: '2025-11-10',
          }),
        ),
      ).toEqual({ ok: true })
      expect(speechInsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          pathway: 'DM1',
          status: 'passed',
        }),
      )

      expect(
        await updatePathwayProgress(
          makeFormData({
            pathwayCode: 'ap1',
            speechTitle: 'Community Action',
            completedAt: '2026-01-10',
          }),
        ),
      ).toEqual({ ok: true })
      expect(speechInsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          pathway: 'AP1',
          status: 'delivered',
          applied_audience_confirmed: 'confirmed',
        }),
      )
    })
  })
})
