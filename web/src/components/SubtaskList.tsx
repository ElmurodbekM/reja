import { Check, GripVertical, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { toast } from 'sonner'
import { applySubtaskPatch, useSubtaskMutations } from '../api/hooks'
import type { Subtask, TaskDetail } from '../api/types'
import { useT } from '../i18n'
import { leaveField } from '../lib/focus'
import { useFlushOnUnmount } from '../lib/useFlushOnUnmount'

type Props = { task: TaskDetail; color: string }

function SubtaskItem({
  st,
  index,
  onToggle,
  onRename,
  onDelete,
  onMove,
  handleRef,
  drag,
}: {
  st: Subtask
  index: number
  onToggle: () => void
  onRename: (title: string) => void
  onDelete: () => void
  onMove: (delta: number) => void
  handleRef: (el: HTMLButtonElement | null) => void
  drag: { onDragStart: (e: DragEvent, i: number) => void; onDragOver: (e: DragEvent, i: number) => void; onDragEnd: () => void; dropBefore: boolean; dragging: boolean }
}) {
  const t = useT()
  const [draft, setDraft] = useState(st.title)
  const cancelled = useRef(false)
  const editing = useRef(false)

  useEffect(() => {
    if (!editing.current) setDraft(st.title)
  }, [st.title])
  useFlushOnUnmount(() => {
    const title = draft.trim()
    if (editing.current && !cancelled.current && title && title !== st.title) onRename(title)
  })

  return (
    <li
      onDragOver={(e) => drag.onDragOver(e, index)}
      className={`group/sub relative flex items-center gap-2 rounded-md py-1 pr-1 pl-0.5 transition-[background-color,opacity] hover:bg-hover ${drag.dragging ? 'opacity-40' : ''}`}
    >
      {drag.dropBefore && <span aria-hidden className="absolute -top-px right-1 left-1 h-0.5 rounded-full bg-(--pc)" />}
      <button
        ref={handleRef}
        type="button"
        draggable
        onDragStart={(e) => drag.onDragStart(e, index)}
        onDragEnd={drag.onDragEnd}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onMove(e.key === 'ArrowUp' ? -1 : 1)
          }
        }}
        aria-label={t('subtasks.reorder', { title: st.title })}
        className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-subtle opacity-0 transition-opacity group-hover/sub:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
      >
        <GripVertical size={14} aria-hidden />
      </button>
      <button
        type="button"
        role="checkbox"
        aria-checked={st.done}
        aria-label={st.title}
        onClick={onToggle}
        className={`flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border-2 border-(--pc) transition-[background-color,transform] duration-150 hover:scale-110 ${st.done ? 'bg-(--pc)' : ''}`}
      >
        {st.done && <Check size={10} strokeWidth={3.5} className="text-white" aria-hidden />}
      </button>
      <input
        value={draft}
        aria-label={t('subtasks.rename')}
        maxLength={500}
        onFocus={() => {
          editing.current = true
          cancelled.current = false
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          editing.current = false
          const title = draft.trim()
          if (cancelled.current || !title) setDraft(st.title)
          else if (title !== st.title) onRename(title)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.preventDefault()
            cancelled.current = true
            leaveField(e.currentTarget)
          }
        }}
        className={`min-w-0 flex-1 bg-transparent py-0.5 text-[13px] outline-none ${st.done ? 'text-muted line-through' : ''}`}
      />
      <button
        type="button"
        onClick={onDelete}
        aria-label={t('subtasks.delete', { title: st.title })}
        className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-subtle opacity-0 transition-[opacity,color] group-hover/sub:opacity-100 hover:text-danger focus-visible:opacity-100"
      >
        <X size={14} />
      </button>
    </li>
  )
}

/** Checklist under a task: add, toggle, rename, delete, and reorder by drag or arrow keys on the handle. */
export function SubtaskList({ task, color }: Props) {
  const t = useT()
  const { create, update, remove } = useSubtaskMutations(task.key)
  const [newTitle, setNewTitle] = useState('')
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropSlot, setDropSlot] = useState<number | null>(null)
  const handles = useRef(new Map<number, HTMLButtonElement>())
  const subtasks = task.subtasks
  const done = subtasks.filter((s) => s.done).length
  const fail = () => toast.error(t('app.error'))

  // Order as of the last move: the optimistic cache write lands a tick later (onMutate awaits
  // cancelQueries), so quick repeated arrow presses must not compute from the stale list.
  const order = useRef(subtasks)
  const seen = useRef(subtasks)
  if (seen.current !== subtasks) {
    seen.current = subtasks
    order.current = subtasks
  }

  function move(id: number, delta: number) {
    const from = order.current.findIndex((s) => s.id === id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= order.current.length) return
    order.current = applySubtaskPatch(order.current, { id, position: to })
    update.mutateAsync({ id, position: to }).catch(fail)
    requestAnimationFrame(() => handles.current.get(id)?.focus())
  }

  function add() {
    const title = newTitle.trim()
    if (!title) return
    setNewTitle('')
    create.mutateAsync({ taskId: task.id, title }).catch(() => {
      setNewTitle(title)
      fail()
    })
  }

  const drag = {
    onDragStart(e: DragEvent, i: number) {
      setDragFrom(i)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', subtasks[i].title)
      const li = (e.currentTarget as HTMLElement).closest('li')
      if (li) e.dataTransfer.setDragImage(li, 16, 14)
    },
    onDragOver(e: DragEvent, i: number) {
      if (dragFrom === null) return
      e.preventDefault()
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      setDropSlot(e.clientY < r.top + r.height / 2 ? i : i + 1)
    },
    onDragEnd() {
      setDragFrom(null)
      setDropSlot(null)
    },
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    if (dragFrom !== null && dropSlot !== null) {
      const to = dropSlot > dragFrom ? dropSlot - 1 : dropSlot
      if (to !== dragFrom) update.mutateAsync({ id: subtasks[dragFrom].id, position: to }).catch(fail)
    }
    drag.onDragEnd()
  }

  // A drop slot right next to the dragged item would not move it; don't draw a line there.
  const showSlot = (slot: number) => dropSlot === slot && dragFrom !== null && slot !== dragFrom && slot !== dragFrom + 1

  return (
    <section aria-label={t('subtasks.title')} style={{ '--pc': color } as CSSProperties}>
      <div className="mb-2 flex items-center gap-3 px-0.5">
        <h3 className="text-[12px] font-semibold text-subtle">{t('subtasks.title')}</h3>
        {subtasks.length > 0 && (
          <>
            <span className="text-[11px] text-subtle tabular-nums">{t('subtasks.progress', { done, total: subtasks.length })}</span>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-chip" aria-hidden>
              <span
                className="block h-full rounded-full bg-(--pc) transition-[width] duration-300 ease-out"
                style={{ width: `${(done / subtasks.length) * 100}%` }}
              />
            </span>
          </>
        )}
      </div>
      <div className="rounded-card bg-card p-1.5 shadow-row">
        {subtasks.length > 0 && (
          <ul onDrop={onDrop} onDragOver={(e) => dragFrom !== null && e.preventDefault()} className="relative mb-0.5">
            {subtasks.map((st, i) => (
              <SubtaskItem
                key={st.id}
                st={st}
                index={i}
                handleRef={(el) => (el ? handles.current.set(st.id, el) : handles.current.delete(st.id))}
                onToggle={() => update.mutateAsync({ id: st.id, done: !st.done }).catch(fail)}
                onRename={(title) => update.mutateAsync({ id: st.id, title }).catch(fail)}
                onDelete={() => remove.mutateAsync(st.id).catch(fail)}
                onMove={(delta) => move(st.id, delta)}
                drag={{ ...drag, dropBefore: showSlot(i), dragging: dragFrom === i }}
              />
            ))}
            {showSlot(subtasks.length) && <span aria-hidden className="absolute right-1 -bottom-px left-1 h-0.5 rounded-full bg-(--pc)" />}
          </ul>
        )}
        <div className="flex items-center gap-2 rounded-md py-1 pr-1 pl-[22px]">
          <Plus size={16} className="shrink-0 text-subtle" aria-hidden />
          <input
            value={newTitle}
            aria-label={t('subtasks.add')}
            placeholder={t('subtasks.add')}
            maxLength={500}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
            className="min-w-0 flex-1 bg-transparent py-0.5 text-[13px] outline-none placeholder:text-subtle"
          />
        </div>
      </div>
    </section>
  )
}
