'use client'

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  computeMemberImmunity,
  drawRoleAssignments,
  isEligibleClubMember,
  rerollSingleSlot,
  type DrawSlotResult,
  type HistoricalMeeting,
  type PickerMember,
  type RolePickerConfig,
  type TargetAssignment,
} from '@/lib/role-picker'
import { isSpeechRoleName } from '@/lib/speech-sync'
import { confirmRandomAssignments } from './actions'
import './role-picker.css'

export interface RolePickerModalProps {
  meetingId: string
  meetingDate: string
  targetAssignments: TargetAssignment[]
  members: PickerMember[]
  pastMeetings: HistoricalMeeting[]
  initialUnavailableIds: string[]
  defaultConfig: RolePickerConfig
}

const TAG_META: Record<
  DrawSlotResult['tag'],
  { label: string; className: string }
> = {
  fair_draw: { label: 'Fair draw', className: 'rp-tag rp-tag--fair' },
  newcomer_friendly: { label: 'Newcomer-friendly', className: 'rp-tag rp-tag--newcomer' },
  immunity_relaxed: { label: 'Immunity relaxed', className: 'rp-tag rp-tag--relaxed' },
  newcomer_relaxed: { label: 'Newcomer relaxed', className: 'rp-tag rp-tag--relaxed' },
  unfilled: { label: 'Unfilled', className: 'rp-tag rp-tag--unfilled' },
}

export default function RolePickerModal({
  meetingId,
  meetingDate,
  targetAssignments,
  members,
  pastMeetings,
  initialUnavailableIds,
  defaultConfig,
}: RolePickerModalProps) {
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const subtitleId = useId()

  const [open, setOpen] = useState(false)
  const [immunitySessions, setImmunitySessions] = useState(
    defaultConfig.volunteerImmunitySessions,
  )
  const [awayIds, setAwayIds] = useState<string[]>(initialUnavailableIds)
  const [mode, setMode] = useState<'instant' | 'live'>('instant')
  const [notifyMembers, setNotifyMembers] = useState(true)
  const [slots, setSlots] = useState<DrawSlotResult[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // Live hat-draw animation state
  const [isAnimating, setIsAnimating] = useState(false)
  const [spinningSlotId, setSpinningSlotId] = useState<string | null>(null)
  const [spinningName, setSpinningName] = useState<string>('')
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set())
  const animationCancelRef = useRef(false)
  const timersRef = useRef<number[]>([])
  const pendingFinalSlotsRef = useRef<DrawSlotResult[]>([])

  const openNonSpeechSlots = useMemo(
    () =>
      targetAssignments.filter(
        (a) => !a.member_id && !isSpeechRoleName(a.role_name),
      ),
    [targetAssignments],
  )

  const config: RolePickerConfig = useMemo(
    () => ({
      volunteerImmunitySessions: immunitySessions,
      randomCooldownSessions: defaultConfig.randomCooldownSessions,
      newcomerMinSpeeches: defaultConfig.newcomerMinSpeeches,
    }),
    [
      immunitySessions,
      defaultConfig.randomCooldownSessions,
      defaultConfig.newcomerMinSpeeches,
    ],
  )

  const eligibleClubMembers = useMemo(
    () => members.filter((m) => isEligibleClubMember(m)),
    [members],
  )

  const alreadyAssignedIds = useMemo(
    () =>
      new Set(
        targetAssignments
          .map((a) => a.member_id)
          .filter((id): id is string => Boolean(id)),
      ),
    [targetAssignments],
  )

  const awaySet = useMemo(() => new Set(awayIds), [awayIds])

  const immunityByMember = useMemo(
    () =>
      computeMemberImmunity({
        members: eligibleClubMembers,
        pastMeetings,
        targetMeetingDate: meetingDate,
        config,
      }),
    [eligibleClubMembers, pastMeetings, meetingDate, config],
  )

  const poolBreakdown = useMemo(() => {
    const eligible: PickerMember[] = []
    const immune: PickerMember[] = []
    const away: PickerMember[] = []
    const assigned: PickerMember[] = []

    for (const m of eligibleClubMembers) {
      if (alreadyAssignedIds.has(m.id)) {
        assigned.push(m)
      } else if (awaySet.has(m.id)) {
        away.push(m)
      } else if ((immunityByMember[m.id]?.status ?? 'eligible') === 'eligible') {
        eligible.push(m)
      } else {
        immune.push(m)
      }
    }

    return { eligible, immune, away, assigned }
  }, [eligibleClubMembers, alreadyAssignedIds, awaySet, immunityByMember])

  function clearAnimationTimers() {
    for (const t of timersRef.current) {
      window.clearTimeout(t)
      window.clearInterval(t)
    }
    timersRef.current = []
  }

  function finishAnimationImmediately() {
    animationCancelRef.current = true
    clearAnimationTimers()
    if (pendingFinalSlotsRef.current.length > 0) {
      setSlots(pendingFinalSlotsRef.current)
      setRevealedIds(new Set(pendingFinalSlotsRef.current.map((s) => s.assignmentId)))
    }
    setSpinningSlotId(null)
    setSpinningName('')
    setIsAnimating(false)
  }

  useEffect(() => {
    return () => {
      animationCancelRef.current = true
      clearAnimationTimers()
    }
  }, [])

  // Sync native <dialog> open state
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  // Close event + Safari light-dismiss fallback matching ConfirmDialog.tsx
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleClose = () => {
      animationCancelRef.current = true
      clearAnimationTimers()
      setIsAnimating(false)
      setSpinningSlotId(null)
      setSpinningName('')
      setOpen(false)
    }

    dialog.addEventListener('close', handleClose)

    let cleanupBackdrop: (() => void) | undefined
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      let pressedOutside = false
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect()
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
      }
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e)
      }
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close()
        }
        pressedOutside = false
      }
      dialog.addEventListener('pointerdown', onPointerDown)
      dialog.addEventListener('pointerup', onPointerUp)
      cleanupBackdrop = () => {
        dialog.removeEventListener('pointerdown', onPointerDown)
        dialog.removeEventListener('pointerup', onPointerUp)
      }
    }

    return () => {
      dialog.removeEventListener('close', handleClose)
      cleanupBackdrop?.()
    }
  }, [])

  function runDraw() {
    setError(null)
    clearAnimationTimers()
    animationCancelRef.current = false

    const result = drawRoleAssignments({
      targetAssignments,
      members,
      pastMeetings,
      targetMeetingDate: meetingDate,
      unavailableMemberIds: awayIds,
      config,
    })

    setWarnings(result.warnings)
    pendingFinalSlotsRef.current = result.slots

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (mode !== 'live' || prefersReducedMotion || result.slots.length === 0) {
      setSlots(result.slots)
      setRevealedIds(new Set(result.slots.map((s) => s.assignmentId)))
      setIsAnimating(false)
      setSpinningSlotId(null)
      setSpinningName('')
      return
    }

    // Live Hat-Draw animation: reveal each slot one at a time
    const namePool = eligibleClubMembers
      .filter((m) => !alreadyAssignedIds.has(m.id) && !awaySet.has(m.id))
      .map((m) => m.full_name?.trim() || 'Member')

    setIsAnimating(true)
    setRevealedIds(new Set())
    setSlots(
      result.slots.map((s) => ({
        ...s,
        memberName: 'Drawing…',
      })),
    )

    let currentIdx = 0

    const revealNext = () => {
      if (animationCancelRef.current) return
      if (currentIdx >= result.slots.length) {
        setSlots(result.slots)
        setSpinningSlotId(null)
        setSpinningName('')
        setIsAnimating(false)
        return
      }

      const slotToReveal = result.slots[currentIdx]
      setSpinningSlotId(slotToReveal.assignmentId)

      let ticks = 0
      const intervalId = window.setInterval(() => {
        if (animationCancelRef.current) {
          window.clearInterval(intervalId)
          return
        }
        ticks += 1
        if (namePool.length > 0) {
          const fakeName = namePool[Math.floor(Math.random() * namePool.length)]
          setSpinningName(fakeName)
          setSlots((prev) =>
            prev.map((s) =>
              s.assignmentId === slotToReveal.assignmentId
                ? { ...s, memberName: fakeName }
                : s,
            ),
          )
        }
        if (ticks >= 7) {
          window.clearInterval(intervalId)
          setSlots((prev) =>
            prev.map((s) =>
              s.assignmentId === slotToReveal.assignmentId ? slotToReveal : s,
            ),
          )
          setRevealedIds((prev) => {
            const next = new Set(prev)
            next.add(slotToReveal.assignmentId)
            return next
          })
          setSpinningSlotId(null)
          currentIdx += 1
          const nextTimer = window.setTimeout(revealNext, 260)
          timersRef.current.push(nextTimer)
        }
      }, 95)

      timersRef.current.push(intervalId)
    }

    revealNext()
  }

  function handleRerollSlot(assignmentId: string) {
    setError(null)
    const updated = rerollSingleSlot({
      currentSlots: slots,
      slotAssignmentId: assignmentId,
      targetAssignments,
      members,
      pastMeetings,
      targetMeetingDate: meetingDate,
      unavailableMemberIds: awayIds,
      config,
    })
    setSlots(updated)
    setWarnings(updated.map((s) => s.warning).filter((w): w is string => Boolean(w)))
    setRevealedIds((prev) => {
      const next = new Set(prev)
      next.add(assignmentId)
      return next
    })
  }

  function handleManualOverride(assignmentId: string, nextMemberId: string) {
    setError(null)
    const normalized = nextMemberId || null
    const pickedMember = normalized
      ? members.find((m) => m.id === normalized)
      : null

    setSlots((prev) => {
      const next = prev.map((s) => {
        if (s.assignmentId !== assignmentId) return s
        if (!normalized || !pickedMember) {
          return {
            ...s,
            memberId: null,
            memberName: null,
            tag: 'unfilled' as const,
            fallbackReason: null,
            warning: undefined,
          }
        }
        const info = immunityByMember[normalized]
        const isImm = info && info.status !== 'eligible'
        const isNewcomerRelaxed = s.isHighPressure && info?.isNewcomer
        return {
          ...s,
          memberId: normalized,
          memberName: pickedMember.full_name?.trim() || 'Member',
          tag: isNewcomerRelaxed
            ? ('newcomer_relaxed' as const)
            : isImm
              ? ('immunity_relaxed' as const)
              : info?.isNewcomer && !s.isHighPressure
                ? ('newcomer_friendly' as const)
                : ('fair_draw' as const),
          fallbackReason: null,
          warning: undefined,
        }
      })
      setWarnings(next.map((s) => s.warning).filter((w): w is string => Boolean(w)))
      return next
    })
  }

  function toggleAwayMember(memberId: string) {
    setAwayIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId],
    )
  }

  function handleConfirm() {
    const filledPayload = slots
      .filter((s) => Boolean(s.memberId))
      .map((s) => ({
        assignment_id: s.assignmentId,
        member_id: s.memberId as string,
      }))

    if (filledPayload.length === 0) {
      setError('Draw or pick at least one member before confirming.')
      return
    }

    setError(null)
    startTransition(async () => {
      const fd = new FormData()
      fd.set('meeting_id', meetingId)
      fd.set('assignments', JSON.stringify(filledPayload))
      fd.set('notify_members', notifyMembers ? 'true' : 'false')

      const res = await confirmRandomAssignments(fd)
      if (res?.error) {
        setError(res.error)
        return
      }
      dialogRef.current?.close()
      setSlots([])
      setWarnings([])
      router.refresh()
    })
  }

  const filledCount = slots.filter((s) => Boolean(s.memberId)).length
  const selectedIdsInOtherSlots = (currentAssignmentId: string) =>
    new Set(
      slots
        .filter((s) => s.assignmentId !== currentAssignmentId && s.memberId)
        .map((s) => s.memberId as string),
    )

  const openCount = openNonSpeechSlots.length

  return (
    <>
      <button
        type="button"
        className="wsc-btn wsc-btn-sm wsc-btn-primary rp-trigger-btn"
        disabled={openCount === 0}
        onClick={() => {
          setAwayIds(initialUnavailableIds)
          setSlots([])
          setWarnings([])
          setError(null)
          setOpen(true)
        }}
      >
        <span>Fill Empty Roles</span>
        {openCount > 0 && (
          <span className="rp-trigger-badge" aria-label={`${openCount} open non-speech roles`}>
            {openCount}
          </span>
        )}
      </button>

      <dialog
        ref={dialogRef}
        className="rp-dialog"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="rp-dialog__header">
          <div>
            <h1 id={titleId} className="rp-dialog__title">
              Fill Empty Roles
            </h1>
            <p id={subtitleId} className="rp-dialog__subtitle">
              Fair random draw for open non-speech roles on{' '}
              {new Date(meetingDate).toLocaleDateString('en-GB', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
              .
            </p>
          </div>
          <button
            type="button"
            className="rp-close-btn"
            aria-label="Close role picker"
            onClick={() => dialogRef.current?.close()}
          >
            &times;
          </button>
        </div>

        <div className="rp-dialog__body">
          {/* Pool Summary */}
          <div className="rp-stats" aria-label="Draw pool summary">
            <div className="rp-stat">
              <span className="rp-stat__value">{openCount}</span>
              <span className="rp-stat__label">Open roles</span>
            </div>
            <div className="rp-stat rp-stat--eligible">
              <span className="rp-stat__value">{poolBreakdown.eligible.length}</span>
              <span className="rp-stat__label">In the hat</span>
            </div>
            <div className="rp-stat rp-stat--immune">
              <span className="rp-stat__value">{poolBreakdown.immune.length}</span>
              <span className="rp-stat__label">Immune</span>
            </div>
            <div className="rp-stat rp-stat--away">
              <span className="rp-stat__value">{poolBreakdown.away.length}</span>
              <span className="rp-stat__label">Away</span>
            </div>
          </div>

          {/* Controls */}
          <div className="rp-controls">
            <div className="rp-controls__row">
              <div className="rp-control-group">
                <label htmlFor="rp-immunity-input" className="rp-control-label">
                  Volunteer immunity (sessions)
                </label>
                <div className="rp-stepper">
                  <button
                    type="button"
                    className="rp-stepper__btn"
                    aria-label="Decrease volunteer immunity sessions"
                    disabled={immunitySessions <= 0 || isAnimating}
                    onClick={() => setImmunitySessions((n) => Math.max(0, n - 1))}
                  >
                    &minus;
                  </button>
                  <input
                    id="rp-immunity-input"
                    type="number"
                    min={0}
                    max={10}
                    value={immunitySessions}
                    disabled={isAnimating}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10)
                      if (Number.isFinite(val)) {
                        setImmunitySessions(Math.min(10, Math.max(0, val)))
                      }
                    }}
                    className="rp-stepper__input"
                  />
                  <button
                    type="button"
                    className="rp-stepper__btn"
                    aria-label="Increase volunteer immunity sessions"
                    disabled={immunitySessions >= 10 || isAnimating}
                    onClick={() => setImmunitySessions((n) => Math.min(10, n + 1))}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="rp-control-group">
                <span className="rp-control-label">Draw style</span>
                <div className="rp-mode-switch" role="group" aria-label="Draw mode">
                  <button
                    type="button"
                    className={`rp-mode-btn${mode === 'instant' ? ' rp-mode-btn--active' : ''}`}
                    aria-pressed={mode === 'instant'}
                    disabled={isAnimating}
                    onClick={() => setMode('instant')}
                  >
                    Instant Draw
                  </button>
                  <button
                    type="button"
                    className={`rp-mode-btn${mode === 'live' ? ' rp-mode-btn--active' : ''}`}
                    aria-pressed={mode === 'live'}
                    disabled={isAnimating}
                    onClick={() => setMode('live')}
                  >
                    Live Hat-Draw
                  </button>
                </div>
              </div>
            </div>

            <div className="rp-draw-bar">
              <button
                type="button"
                className="wsc-btn wsc-btn-primary rp-btn-min"
                disabled={openCount === 0 || isAnimating || isPending}
                onClick={runDraw}
              >
                {slots.length === 0 ? 'Draw Names' : 'Re-roll All'}
              </button>
              {isAnimating && (
                <button
                  type="button"
                  className="wsc-btn wsc-btn-ghost rp-btn-min"
                  onClick={finishAnimationImmediately}
                >
                  Skip animation
                </button>
              )}
            </div>
          </div>

          {/* Away members checklist */}
          <details className="rp-details">
            <summary className="rp-details__summary">
              Mark away members ({poolBreakdown.away.length} away)
            </summary>
            <div className="rp-details__content">
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-3)' }}>
                Members who marked themselves away on their dashboard are pre-checked.
                Tick anyone else who is on holiday or unavailable tonight.
              </p>
              <div className="rp-away-grid">
                {eligibleClubMembers
                  .filter((m) => !alreadyAssignedIds.has(m.id))
                  .map((m) => {
                    const checked = awaySet.has(m.id)
                    return (
                      <label
                        key={m.id}
                        className={`rp-away-option${checked ? ' rp-away-option--checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isAnimating}
                          onChange={() => toggleAwayMember(m.id)}
                        />
                        <span>{m.full_name?.trim() || 'Member'}</span>
                      </label>
                    )
                  })}
              </div>
            </div>
          </details>

          {/* Transparency breakdown */}
          <details className="rp-details">
            <summary className="rp-details__summary">
              View who&apos;s in the hat &amp; who&apos;s immune
            </summary>
            <div className="rp-details__content">
              <div>
                <h2 className="rp-pool-group__title">
                  In the hat ({poolBreakdown.eligible.length})
                </h2>
                {poolBreakdown.eligible.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-3)' }}>
                    No non-immune members currently available.
                  </p>
                ) : (
                  <ul className="rp-pool-list">
                    {poolBreakdown.eligible.map((m) => {
                      const info = immunityByMember[m.id]
                      return (
                        <li key={m.id} className="rp-pool-item">
                          <span className="rp-pool-item__name">
                            {m.full_name?.trim() || 'Member'}
                            {info?.isNewcomer && (
                              <span className="rp-tag rp-tag--newcomer">Newcomer</span>
                            )}
                          </span>
                          <span className="rp-pool-item__reason">{info?.reason}</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              <div>
                <h2 className="rp-pool-group__title">
                  Immune / Resting ({poolBreakdown.immune.length})
                </h2>
                {poolBreakdown.immune.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-3)' }}>
                    Nobody is currently immune or on cooldown.
                  </p>
                ) : (
                  <ul className="rp-pool-list">
                    {poolBreakdown.immune.map((m) => {
                      const info = immunityByMember[m.id]
                      return (
                        <li key={m.id} className="rp-pool-item">
                          <span className="rp-pool-item__name">
                            {m.full_name?.trim() || 'Member'}
                            <span
                              className={`rp-tag ${
                                info?.status === 'volunteer_immune'
                                  ? 'rp-tag--fair'
                                  : 'rp-tag--relaxed'
                              }`}
                            >
                              {info?.status === 'volunteer_immune' ? 'Volunteer immune' : 'Cooldown'}
                            </span>
                          </span>
                          <span className="rp-pool-item__reason">{info?.reason}</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              {(poolBreakdown.away.length > 0 || poolBreakdown.assigned.length > 0) && (
                <div>
                  <h2 className="rp-pool-group__title">
                    Excluded ({poolBreakdown.away.length + poolBreakdown.assigned.length})
                  </h2>
                  <ul className="rp-pool-list">
                    {poolBreakdown.away.map((m) => (
                      <li key={m.id} className="rp-pool-item">
                        <span className="rp-pool-item__name">
                          {m.full_name?.trim() || 'Member'}
                          <span className="rp-tag rp-tag--relaxed">Away</span>
                        </span>
                        <span className="rp-pool-item__reason">
                          Marked unavailable for this session
                        </span>
                      </li>
                    ))}
                    {poolBreakdown.assigned.map((m) => (
                      <li key={m.id} className="rp-pool-item">
                        <span className="rp-pool-item__name">
                          {m.full_name?.trim() || 'Member'}
                          <span className="rp-tag">Already assigned</span>
                        </span>
                        <span className="rp-pool-item__reason">
                          Already holds a role in this session
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>

          {/* Live animation status */}
          {isAnimating && (
            <div className="rp-live-banner" role="status" aria-live="polite">
              <span className="rp-live-banner__text">
                Drawing from the hat… {spinningName ? `checking ${spinningName}` : ''}
              </span>
              <button
                type="button"
                className="wsc-btn wsc-btn-sm wsc-btn-ghost-light rp-btn-min"
                onClick={finishAnimationImmediately}
              >
                Skip animation
              </button>
            </div>
          )}

          {/* Error & Warning banners */}
          {error && (
            <p className="rp-alert rp-alert--error" role="alert">
              {error}
            </p>
          )}

          {!isAnimating && warnings.length > 0 && (
            <div className="rp-alert rp-alert--warning" role="status" aria-live="polite">
              <strong>Heads up:</strong>
              <ul>
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Preview & Review */}
          <div className="rp-results">
            <h2 className="rp-results__heading">
              Proposed assignments ({filledCount}/{openCount})
            </h2>

            {slots.length === 0 ? (
              <div className="rp-empty-draw">
                Click <strong>Draw Names</strong> above to preview fair picks before saving.
              </div>
            ) : (
              slots.map((slot) => {
                const isSpinning = spinningSlotId === slot.assignmentId
                const isRevealed =
                  !isSpinning && revealedIds.has(slot.assignmentId) && mode === 'live'
                const meta = TAG_META[slot.tag]
                const otherSelected = selectedIdsInOtherSlots(slot.assignmentId)

                const overrideOptions = eligibleClubMembers.filter(
                  (m) =>
                    !alreadyAssignedIds.has(m.id) &&
                    (!otherSelected.has(m.id) || m.id === slot.memberId),
                )

                return (
                  <div
                    key={slot.assignmentId}
                    className={`rp-slot${isSpinning ? ' rp-slot--spinning' : ''}${
                      isRevealed ? ' rp-slot--revealed' : ''
                    }`}
                  >
                    <div className="rp-slot__info">
                      <span className="rp-slot__role">
                        {slot.roleName}
                        {!isSpinning && (
                          <span className={meta.className}>{meta.label}</span>
                        )}
                      </span>
                      {slot.isHighPressure && (
                        <span className="rp-slot__hint">Experienced role</span>
                      )}
                      <span
                        className={`rp-slot__picked${
                          !slot.memberId && !isSpinning ? ' rp-slot__picked--unfilled' : ''
                        }`}
                      >
                        {slot.memberName ?? 'No candidate available'}
                      </span>
                    </div>

                    <div className="rp-slot__controls">
                      <label
                        className="visually-hidden"
                        htmlFor={`rp-override-${slot.assignmentId}`}
                      >
                        Override member for {slot.roleName}
                      </label>
                      <select
                        id={`rp-override-${slot.assignmentId}`}
                        className="rp-slot__select"
                        value={slot.memberId ?? ''}
                        disabled={isAnimating || isPending}
                        onChange={(e) =>
                          handleManualOverride(slot.assignmentId, e.target.value)
                        }
                      >
                        <option value="">— Leave open —</option>
                        {overrideOptions.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name?.trim() || 'Member'}
                            {awaySet.has(m.id) ? ' (away)' : ''}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        className="wsc-btn wsc-btn-sm wsc-btn-ghost rp-slot__reroll"
                        disabled={isAnimating || isPending}
                        onClick={() => handleRerollSlot(slot.assignmentId)}
                      >
                        Re-roll
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        <div className="rp-dialog__footer">
          <label className="rp-notify-label">
            <input
              type="checkbox"
              checked={notifyMembers}
              disabled={isPending}
              onChange={(e) => setNotifyMembers(e.target.checked)}
            />
            <span>Email picked members with their role guide</span>
          </label>

          <div className="rp-footer-actions">
            <button
              type="button"
              className="wsc-btn wsc-btn-ghost"
              disabled={isPending}
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
            <button
              type="button"
              className="wsc-btn wsc-btn-primary"
              disabled={filledCount === 0 || isAnimating || isPending}
              onClick={handleConfirm}
            >
              {isPending ? 'Assigning…' : `Confirm & Assign All (${filledCount})`}
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}
