import { DndContext, DragOverlay } from '@dnd-kit/core'
import { ListTodo, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useMoveTask, useSprintMutations, useSprints, useTasks } from '../api/hooks'
import type { Sprint, Task } from '../api/types'
import { CompleteSprintDialog } from '../components/CompleteSprintDialog'
import { EmptyState } from '../components/EmptyState'
import { RowOverlay, SprintBlock } from '../components/SprintBlock'
import { sprintName } from '../components/SprintHeader'
import { EditSprintDialog, StartSprintDialog } from '../components/StartSprintDialog'
import { useT } from '../i18n'
import { backlogMove, blockSprintId, openSprints, sprintBlock, toBlocks, type BlockId } from '../lib/backlogDrop'
import { useContainerDnd } from '../lib/useContainerDnd'
import { useProject } from './ProjectLayout'

type DialogState = { kind: 'start' | 'edit' | 'complete'; sprint: Sprint } | null

const NO_TASKS: Task[] = []
const NO_SPRINTS: Sprint[] = []

function Skeleton() {
  return (
    <div className="flex flex-col gap-[5px]" aria-hidden>
      <div className="mb-2 h-3 w-24 animate-pulse rounded bg-chip" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-[38px] animate-pulse rounded-card bg-card shadow-row" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  )
}

/**
 * Backlog tab: open sprints (active first, then planned) and the backlog, as blocks of task rows.
 * Tasks drag between blocks (into a sprint, or back to the backlog) and reorder within one.
 * Without sprints this is simply the project's task list with a subtle "Create sprint".
 */
export default function ProjectBacklog() {
  const t = useT()
  const project = useProject()
  const [, setSearch] = useSearchParams()
  const tasksQ = useTasks(project.id)
  const sprintsQ = useSprints(project.id)
  const move = useMoveTask()
  const { create, remove } = useSprintMutations()
  const [dialog, setDialog] = useState<DialogState>(null)

  const tasks = tasksQ.data ?? NO_TASKS
  const allSprints = sprintsQ.data ?? NO_SPRINTS
  const sprints = useMemo(() => openSprints(allSprints), [allSprints])
  const sprintById = useMemo(() => new Map(sprints.map((s) => [s.id, s])), [sprints])
  const byId = useMemo(() => new Map(tasks.map((x) => [x.id, x])), [tasks])

  const dnd = useContainerDnd<BlockId>({
    containers: toBlocks(tasks, allSprints),
    resetOn: tasks,
    layout: 'stack',
    onDrop: (id, drop) => move.mutate({ id, ...backlogMove(drop) }),
    name: (b) => {
      const s = sprintById.get(blockSprintId(b) ?? -1)
      return s ? sprintName(s, t) : t('backlog.title')
    },
    taskKey: (id) => byId.get(id)?.key ?? '',
    messages: { instructions: 'backlog.instructions', over: 'backlog.over', dropped: 'backlog.dropped' },
  })

  function open(task: Task) {
    if (dnd.suppressClick()) return
    setSearch((prev) => {
      const next = new URLSearchParams(prev)
      next.set('task', task.key)
      return next
    })
  }

  const createSprint = () => create.mutate({ projectId: project.id }, { onError: () => toast.error(t('app.error')) })
  const deleteSprint = (s: Sprint) =>
    remove.mutate(s.id, {
      onSuccess: () => toast(t('sprint.deleted', { name: sprintName(s, t) })),
      onError: () => toast.error(t('app.error')),
    })

  if (tasksQ.isPending || sprintsQ.isPending) return <Skeleton />
  if (tasksQ.isError || sprintsQ.isError) return <p className="py-10 text-center text-muted">{t('app.error')}</p>
  if (tasks.length === 0 && sprints.length === 0)
    return <EmptyState icon={ListTodo} tone={project.color} title={t('tasks.emptyTitle')} text={t('tasks.emptyText')} />

  const active = dnd.activeId !== null ? byId.get(dnd.activeId) : undefined
  const blockProps = (id: BlockId) => ({ id, ids: dnd.items[id] ?? [], byId, project, target: dnd.target === id, onOpen: open })

  return (
    // No transform animation on this wrapper: it would become the containing block of the fixed drag overlay.
    <div className="w-full max-w-[920px] pb-16">
      <DndContext {...dnd.contextProps}>
        <div role="group" aria-label={t('backlog.label')} className="flex flex-col gap-7">
          {sprints.map((s) => (
            <SprintBlock
              key={s.id}
              {...blockProps(sprintBlock(s.id))}
              sprint={s}
              onStart={() => setDialog({ kind: 'start', sprint: s })}
              onComplete={() => setDialog({ kind: 'complete', sprint: s })}
              onEdit={() => setDialog({ kind: 'edit', sprint: s })}
              onDelete={() => deleteSprint(s)}
            />
          ))}
          <SprintBlock
            {...blockProps('backlog')}
            sprint={null}
            action={
              <button
                type="button"
                onClick={createSprint}
                disabled={create.isPending}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[12px] text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-50"
              >
                <Plus size={13} aria-hidden />
                {t('sprint.create')}
              </button>
            }
          />
        </div>
        <DragOverlay>{active ? <RowOverlay task={active} project={project} /> : null}</DragOverlay>
      </DndContext>

      {dialog?.kind === 'start' && (
        <StartSprintDialog
          sprint={dialog.sprint}
          project={project}
          onClose={() => setDialog(null)}
          // Its Start button disappears once the sprint is active; land on the sprint's heading instead.
          onStarted={() => {
            const id = dialog.sprint.id
            setTimeout(() => document.querySelector<HTMLElement>(`[data-sprint-block="${id}"] h2`)?.focus())
          }}
        />
      )}
      {dialog?.kind === 'edit' && <EditSprintDialog sprint={dialog.sprint} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'complete' && <CompleteSprintDialog sprint={dialog.sprint} project={project} onClose={() => setDialog(null)} />}
    </div>
  )
}
