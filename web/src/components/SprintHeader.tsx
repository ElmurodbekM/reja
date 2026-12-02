import { CalendarRange } from 'lucide-react'
import type { Project, Sprint } from '../api/types'
import { useLang, useT } from '../i18n'
import { dateRange } from '../lib/dates'

/** A sprint's display name: its own name, or the default "Sprint N". */
export function sprintName(sprint: Sprint, t: ReturnType<typeof useT>): string {
  return sprint.name || t('sprint.default', { n: sprint.number })
}

type Props = { sprint: Sprint; project: Project; onComplete: () => void }

/** Active sprint strip above the board: name, dates, progress in the project color, Complete. */
export function SprintHeader({ sprint, project, onComplete }: Props) {
  const t = useT()
  const lang = useLang()
  const pct = sprint.taskCount > 0 ? Math.round((sprint.doneCount / sprint.taskCount) * 100) : 0
  const progress = t('sprint.progress', { done: sprint.doneCount, total: sprint.taskCount })

  return (
    <div data-sprint-header className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] bg-card px-4 py-2.5 shadow-row">
      <div className="flex min-w-0 items-baseline gap-3">
        <h2 className="truncate text-[13px] font-bold">{sprintName(sprint, t)}</h2>
        {sprint.startDate && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] whitespace-nowrap text-subtle">
            <CalendarRange size={12} aria-hidden />
            {dateRange(sprint.startDate, sprint.endDate, lang)}
          </span>
        )}
      </div>
      <div className="order-last flex min-w-40 flex-1 items-center gap-3 max-sm:basis-full sm:order-none">
        <div
          role="progressbar"
          aria-label={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-chip"
        >
          <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${pct}%`, background: project.color }} />
        </div>
        <span className="text-[12px] whitespace-nowrap text-muted tabular-nums" title={progress}>
          {sprint.doneCount} / {sprint.taskCount}
        </span>
      </div>
      <button
        type="button"
        onClick={onComplete}
        className="ml-auto cursor-pointer rounded-[7px] bg-primary px-3 py-[5px] text-[12px] font-medium text-primary-fg transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] sm:ml-0"
      >
        {t('sprint.complete')}
      </button>
    </div>
  )
}
