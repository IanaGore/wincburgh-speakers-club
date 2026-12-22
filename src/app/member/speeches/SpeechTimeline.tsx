'use client'

import { useMemo, useState } from 'react'
import {
  GENERAL_PATHWAY_CODE,
  isAdvancedCode,
  isAppliedCode,
  isDiplomaCode,
  isFoundationCode,
} from '@/lib/pathways'
import SpeechCard from './SpeechCard'
import type { MeetingOption, MemberOption, SpeechItem } from './types'

type FilterKey =
  | 'all'
  | 'upcoming'
  | 'delivered'
  | 'foundation'
  | 'advanced'
  | 'diploma'
  | 'applied'
  | 'general'

const FILTER_OPTIONS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'upcoming', label: 'Planned' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'foundation', label: 'Foundation' },
  { key: 'advanced', label: 'Achievement' },
  { key: 'diploma', label: 'Diploma' },
  { key: 'applied', label: 'Applied' },
  { key: 'general', label: 'General' },
]

export default function SpeechTimeline({
  speeches,
  meetings,
  evaluatorOptions,
  todayIso,
}: {
  speeches: SpeechItem[]
  meetings: MeetingOption[]
  evaluatorOptions: MemberOption[]
  todayIso: string
}) {
  const [filter, setFilter] = useState<FilterKey>('all')
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return speeches.filter(speech => {
      const isPlanned =
        speech.status === 'planned' ||
        (Boolean(speech.speech_date) && (speech.speech_date ?? '') > todayIso)

      if (filter === 'upcoming' && !isPlanned) return false
      if (filter === 'delivered' && isPlanned) return false
      if (filter === 'foundation' && !isFoundationCode(speech.pathway)) return false
      if (filter === 'advanced' && !isAdvancedCode(speech.pathway)) return false
      if (filter === 'diploma' && !isDiplomaCode(speech.pathway)) return false
      if (filter === 'applied' && !isAppliedCode(speech.pathway)) return false
      if (
        filter === 'general' &&
        (isFoundationCode(speech.pathway) ||
          isAdvancedCode(speech.pathway) ||
          isDiplomaCode(speech.pathway) ||
          isAppliedCode(speech.pathway)) &&
        speech.pathway?.toUpperCase() !== GENERAL_PATHWAY_CODE
      ) {
        return false
      }

      if (!q) return true
      const haystack = [
        speech.title,
        speech.pathway ?? '',
        speech.project ?? '',
        speech.chair_intro ?? '',
        speech.applied_purpose ?? '',
        speech.applied_objective ?? '',
        speech.evaluator_name ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [speeches, filter, query, todayIso])

  if (speeches.length === 0) {
    return (
      <div className="wsc-card speech-card__empty">
        No speeches recorded yet. Use <strong>+ Add a Speech</strong> above or volunteer for a
        speech slot on your Dashboard.
      </div>
    )
  }

  return (
    <div className="speech-timeline">
      <search className="speech-timeline__controls" aria-label="Filter and search your speeches">
        <div className="speech-timeline__pills" role="group" aria-label="Filter speeches">
          {FILTER_OPTIONS.map(opt => (
            <button
              key={opt.key}
              type="button"
              aria-pressed={filter === opt.key}
              onClick={() => setFilter(opt.key)}
              className={`speech-filter-pill${filter === opt.key ? ' is-active' : ''}`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="visually-hidden" htmlFor="speech-timeline-search">
          Search speeches
        </label>
        <input
          id="speech-timeline-search"
          type="search"
          placeholder="Search title, level, evaluator…"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="wsc-input speech-timeline__search"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </search>

      {filtered.length === 0 ? (
        <div className="wsc-card speech-card__empty">
          No speeches match that filter.
        </div>
      ) : (
        <div className="speeches-list">
          {filtered.map(speech => (
            <SpeechCard
              key={speech.id}
              speech={speech}
              meetings={meetings}
              evaluatorOptions={evaluatorOptions}
              todayIso={todayIso}
            />
          ))}
        </div>
      )}
    </div>
  )
}
