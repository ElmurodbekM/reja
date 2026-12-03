import { useId, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import { useSprintMutations, useSprints } from '../api/hooks'
import type { Project, Sprint } from '../api/types'
import { useT } from '../i18n'
import { openSprints } from '../lib/backlogDrop'
import { localToday } from '../lib/dates'
import { FormDialog } from './Dialog'
import { sprintName } from './SprintHeader'

type CarryOver = 'next' | 'backlog'

type Props = { sprint: Sprint; project: Project; onClose: () => void }

/**
 * Completes the active sprint: shows its progress and, when tasks are unfinished, where they go —
 * the next planned sprint (default; the server creates one if there is none) or the backlog.
 */
export function CompleteSprintDialog({ sprint, project, onClose }: Props) {
  const t = useT()
  const id = useId()
  const { complete } = useSprintMutations()
  const { data: sprints = [] } = useSprints(project.id)
  const [carry, setCarry] = useState<CarryOver>('next')
  const [error, setError] = useState<string | null>(null)
  const name = sprintName(sprint, t)
  const next = openSprints(sprints).find((s) => s.state === 'planned')
  const open = sprint.taskCount - sprint.doneCount
  const pct = sprint.taskCount > 0 ? Math.round((sprint.doneCount / sprint.taskCount) * 100) : 0

  async function submit() {
    setError(null)
    // With nothing left open there is nothing to carry; 'next' would make the server create an empty sprint.
    try {
      await complete.mutateAsync({ id: sprint.id, today: localToday(), carryOver: open > 0 ? carry : 'backlog' })
      toast(t('sprint.completed', { name }))
      return true
    } catch {
      setError(t('app.error'))
      return false
    }
  }

  const options: { value: CarryOver; title: string; hint: string }[] = [
    { value: 'next', title: t('sprint.carryNext'), hint: next ? t('sprint.carryNextInto', { name: sprintName(next, t) }) : t('sprint.carryNextNew') },
    { value: 'backlog', title: t('sprint.carryBacklog'), hint: t('sprint.carryBacklogHint') },
  ]

  return (
    <FormDialog
      title={t('sprint.completeTitle', { name })}
      submitLabel={t('sprint.completeButton')}
      busy={complete.isPending}
      error={error}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="rounded-card bg-bg px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-3 text-[13px]">
          <span>{t('sprint.progress', { done: sprint.doneCount, total: sprint.taskCount })}</span>
          <span className="text-[12px] text-subtle tabular-nums">{pct}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-chip" aria-hidden>
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: project.color }} />
        </div>
      </div>

      {open > 0 ? (
        <fieldset className="mt-5">
          <legend className="mb-2 text-[12px] font-medium text-muted">{t('sprint.openLeft', { n: open })}</legend>
          <div className="flex flex-col gap-2">
            {options.map((o) => {
              const on = carry === o.value
              return (
                <label
                  key={o.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-[10px] border px-3.5 py-2.5 transition-[border-color,background-color] duration-150 ${
                    on ? 'border-(--pc) bg-[color-mix(in_srgb,var(--pc)_6%,transparent)]' : 'border-line hover:bg-hover'
                  }`}
                  style={{ '--pc': project.color } as CSSProperties}
                >
                  <input
                    type="radio"
                    name={`${id}-carry`}
                    value={o.value}
                    checked={on}
                    onChange={() => setCarry(o.value)}
                    aria-labelledby={`${id}-${o.value}`}
                    aria-describedby={`${id}-${o.value}-hint`}
                    className="mt-[3px] size-3.5 shrink-0 cursor-pointer accent-(--pc)"
                  />
                  <span className="min-w-0">
                    <span id={`${id}-${o.value}`} className="block text-[13px] font-medium">
                      {o.title}
                    </span>
                    <span id={`${id}-${o.value}-hint`} className="block text-[12px] text-subtle">
                      {o.hint}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      ) : (
        <p className="mt-4 text-[13px] text-muted">{t('sprint.allDone')}</p>
      )}
    </FormDialog>
  )
}
