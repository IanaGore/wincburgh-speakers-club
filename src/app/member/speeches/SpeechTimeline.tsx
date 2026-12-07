'use client'

import { useMemo, useState } from 'react'
import {
  GENERAL_PATHWAY_CODE,
  isAdvancedCode,
  isFoundationCode,
} from '@/lib/pathways'
import SpeechCard from './SpeechCard'
import type { MeetingOption, MemberOption, SpeechItem } from './types'

type FilterKey = 'all' | 'upcoming' | 'delivered' | 'foundation' | 'advanced' | 'general'

const FILTER_OPTIONS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'upcoming', label: 'Planned' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'foundation', label: 'Foundation (F1–F5)' },
  { key: 'advanced', label: 'Advanced (A1–A5)' },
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
      if (
        filter === 'general' &&
        (isFoundationCode(speech.pathway) || isAdvancedCode(speech.pathway)) &&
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
        No speeches recorded yet — volunteer for a speech slot on the dashboard or log one on the
        right.
      </div>
    )
  }

  return (
    <div className="speech-timeline">
      <div className="speech-timeline__controls">
        <div className="speech-timeline__pills" role="tablist" aria-label="Filter speeches">
          {FILTER_OPTIONS.map(opt => (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={filter === opt.key}
              onClick={() => setFilter(opt.key)}
              className={`speech-filter-pill${filter === opt.key ? ' is-active' : ''}`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          aria-label="Search speeches"
          placeholder="Search title, level, evaluator…"
          className="wsc-input speech-timeline__search"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>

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
