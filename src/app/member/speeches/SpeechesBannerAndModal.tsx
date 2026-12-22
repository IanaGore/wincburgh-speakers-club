'use client'

import { useState } from 'react'
import type { TrackProgressSummary } from '@/lib/pathways'
import NextSpeechBanner from './NextSpeechBanner'
import AddSpeechModal from './AddSpeechModal'
import type { MeetingOption, MemberOption } from './types'

type SpeechesBannerAndModalProps = {
  trackProgress: TrackProgressSummary
  unreadFeedbackCount: number
  meetings: MeetingOption[]
  evaluatorOptions: MemberOption[]
  todayIso: string
}

export default function SpeechesBannerAndModal({
  trackProgress,
  unreadFeedbackCount,
  meetings,
  evaluatorOptions,
  todayIso,
}: SpeechesBannerAndModalProps) {
  const [modalOpen, setModalOpen] = useState(false)

  return (
    <>
      <NextSpeechBanner
        trackProgress={trackProgress}
        unreadFeedbackCount={unreadFeedbackCount}
        onAddSpeech={() => setModalOpen(true)}
      />

      <AddSpeechModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        meetings={meetings}
        evaluatorOptions={evaluatorOptions}
        defaultDate={todayIso}
        defaultPathway={trackProgress.nextMilestone?.code ?? ''}
      />
    </>
  )
}
