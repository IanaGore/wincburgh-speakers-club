'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import AssignmentRow, {
  type MeetingAssignmentItem,
  type MemberOption,
} from './AssignmentRow'
import { reorderRoles } from './actions'

type SortableRolesListProps = {
  meetingId: string
  assignments: MeetingAssignmentItem[]
  members: MemberOption[]
}

function getOtherAssignmentsByMember(
  assignments: MeetingAssignmentItem[],
  excludeAssignmentId: string,
): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  for (const a of assignments) {
    if (!a.member_id || a.id === excludeAssignmentId) continue
    if (!map[a.member_id]) {
      map[a.member_id] = []
    }
    map[a.member_id].push(a.role_name)
  }
  return map
}

export default function SortableRolesList({
  meetingId,
  assignments,
  members,
}: SortableRolesListProps) {
  const router = useRouter()
  const [items, setOptimisticItems] = useOptimistic<
    MeetingAssignmentItem[],
    MeetingAssignmentItem[]
  >(assignments, (_current, next) => next)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function commitOrder(nextItems: MeetingAssignmentItem[]) {
    setError(null)

    startTransition(async () => {
      setOptimisticItems(nextItems)
      try {
        const result = await reorderRoles(
          meetingId,
          nextItems.map((item) => item.id),
        )
        if (result?.error) {
          setError(result.error)
          return
        }
        router.refresh()
      } catch {
        setError('Could not save the new role order. Please try again.')
      }
    })
  }

  function moveItem(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      toIndex < 0 ||
      toIndex >= items.length ||
      isPending
    ) {
      return
    }
    const next = [...items]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    commitOrder(next)
  }

  function handleDrop(targetIndex: number) {
    if (dragIndex === null) {
      setDragOverIndex(null)
      return
    }
    const from = dragIndex
    setDragIndex(null)
    setDragOverIndex(null)
    if (from === targetIndex) return
    moveItem(from, targetIndex)
  }

  if (items.length === 0) {
    return (
      <p style={{ color: 'var(--ink-3)' }}>
        No roles assigned. Add some on the right.
      </p>
    )
  }

  return (
    <div className="meeting-roles-sortable">
      {error && (
        <p role="alert" className="meeting-manage__alert" style={{ marginBottom: '0.75rem' }}>
          {error}
        </p>
      )}
      {items.map((a, index) => {
        const isEditing = editingId === a.id
        const isDragging = dragIndex === index
        const isOver = dragOverIndex === index && dragIndex !== null && dragIndex !== index
        return (
          <div
            key={a.id}
            draggable={!isEditing && !isPending}
            onDragStart={(e) => {
              if (isEditing || isPending) {
                e.preventDefault()
                return
              }
              setDragIndex(index)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', a.id)
            }}
            onDragOver={(e) => {
              if (dragIndex === null || dragIndex === index) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (dragOverIndex !== index) setDragOverIndex(index)
            }}
            onDragLeave={() => {
              if (dragOverIndex === index) setDragOverIndex(null)
            }}
            onDrop={(e) => {
              e.preventDefault()
              handleDrop(index)
            }}
            onDragEnd={() => {
              setDragIndex(null)
              setDragOverIndex(null)
            }}
            className={`meeting-role-sortable-item${
              isDragging ? ' meeting-role-sortable-item--dragging' : ''
            }${isOver ? ' meeting-role-sortable-item--over' : ''}`}
          >
            <AssignmentRow
              assignment={a}
              meetingId={meetingId}
              members={members}
              otherAssignmentsByMember={getOtherAssignmentsByMember(items, a.id)}
              index={index}
              total={items.length}
              isReordering={isPending}
              onMoveUp={() => moveItem(index, index - 1)}
              onMoveDown={() => moveItem(index, index + 1)}
              onEditingChange={(editing) =>
                setEditingId((curr) => (editing ? a.id : curr === a.id ? null : curr))
              }
            />
          </div>
        )
      })}
    </div>
  )
}
