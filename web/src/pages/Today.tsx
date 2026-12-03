import { FolderPlus, Plus, Sun } from 'lucide-react'
import { useId } from 'react'
import { useSearchParams } from 'react-router'
import { useProjects, useToday } from '../api/hooks'
import type { Project, Task, TodayData } from '../api/types'
import { EmptyState } from '../components/EmptyState'
import { useProjectDialog } from '../components/ProjectDialog'
import { TaskRow } from '../components/TaskRow'
import { useLang, useT, type TKey } from '../i18n'
import { longDate } from '../lib/dates'
import { useLocalToday } from '../lib/useLocalToday'

const GROUPS: { key: keyof TodayData; title: TKey }[] = [
  { key: 'overdue', title: 'today.overdue' },
  { key: 'dueToday', title: 'today.dueToday' },
  { key: 'inProgress', title: 'today.inProgress' },
]

function Group({ title, tasks, projects, onOpen, hideDue }: { title: string; tasks: Task[]; projects: Map<number, Project>; onOpen: (t: Task) => void; hideDue?: boolean }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="animate-rise mt-6 first:mt-0">
      <div className="mb-2 flex items-baseline gap-2 px-0.5">
        <h2 id={id} className="text-[12px] font-semibold text-subtle">
          {title}
        </h2>
        <span className="text-[11px] text-subtle/70 tabular-nums">{tasks.length}</span>
      </div>
      <div className="flex flex-col gap-[5px]">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} project={projects.get(task.projectId)} onOpen={onOpen} hideDue={hideDue} />
        ))}
      </div>
    </section>
  )
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-[5px]" aria-hidden>
      <div className="mb-2 h-3 w-20 animate-pulse rounded bg-chip" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[38px] animate-pulse rounded-card bg-card shadow-row" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  )
}

/** Start screen: overdue, due today and in-progress tasks across all active projects. */
export default function Today() {
  const t = useT()
  const lang = useLang()
  const openProjectDialog = useProjectDialog()
  const [, setSearch] = useSearchParams()
  const projectsQ = useProjects()
  const todayQ = useToday()
  const today = useLocalToday()

  const projects = new Map((projectsQ.data ?? []).map((p) => [p.id, p]))
  const hasProjects = (projectsQ.data ?? []).some((p) => !p.archived)
  const open = (task: Task) =>
    setSearch((prev) => {
      const next = new URLSearchParams(prev)
      next.set('task', task.key)
      return next
    })

  let body
  if (projectsQ.isPending || todayQ.isPending) body = <Skeleton />
  else if (projectsQ.isError || todayQ.isError) body = <p className="py-10 text-center text-muted">{t('app.error')}</p>
  else if (!hasProjects)
    body = (
      <EmptyState
        icon={FolderPlus}
        tone="#8b5cf6"
        title={t('project.emptyTitle')}
        text={t('project.emptyText')}
        action={
          <button
            type="button"
            onClick={() => openProjectDialog('create')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-medium text-primary-fg shadow-card transition-[opacity,transform] hover:opacity-90 active:scale-[0.98]"
          >
            <Plus size={15} strokeWidth={2.5} aria-hidden />
            {t('project.create')}
          </button>
        }
      />
    )
  else {
    const groups = GROUPS.filter((g) => todayQ.data[g.key].length > 0)
    body =
      groups.length === 0 ? (
        <EmptyState icon={Sun} tone="#e8a317" title={t('today.clearTitle')} text={t('today.clearText')} />
      ) : (
        groups.map((g) => (
          <Group key={g.key} title={t(g.title)} tasks={todayQ.data[g.key]} projects={projects} onOpen={open} hideDue={g.key === 'dueToday'} />
        ))
      )
  }

  return (
    <main className="mx-auto w-full max-w-[780px] px-4 pt-6 pb-16 sm:px-8 md:pt-10">
      <header className="mb-6 px-0.5">
        <h1 className="text-[22px] font-bold tracking-[-0.02em]">{t('today.title')}</h1>
        <p className="mt-0.5 text-[12px] text-subtle">{longDate(today, lang)}</p>
      </header>
      {body}
    </main>
  )
}
