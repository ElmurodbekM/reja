import { ListFilter, ListTodo } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useTasks } from '../api/hooks'
import type { Task } from '../api/types'
import { EmptyState } from '../components/EmptyState'
import { FilterBar } from '../components/FilterBar'
import { TaskRow } from '../components/TaskRow'
import { useT } from '../i18n'
import { parseFilters, toQuery, type TaskFilters } from '../lib/filters'
import { useProject } from './ProjectLayout'

/** All tasks tab: the project's tasks as rows, filtered and sorted by URL params (linkable views). */
export default function ProjectTasks() {
  const t = useT()
  const project = useProject()
  const [search, setSearch] = useSearchParams()
  const filters = parseFilters(search)
  const { data: tasks, isPending, isError } = useTasks(project.id, filters)
  const filtered = Object.keys(filters).some((k) => k !== 'sort')

  // Filters replace the query; an open task panel (?task=) stays open.
  function setFilters(f: TaskFilters) {
    const next = new URLSearchParams(toQuery(f))
    const task = search.get('task')
    if (task) next.set('task', task)
    setSearch(next, { replace: true })
  }

  const open = (task: Task) =>
    setSearch((prev) => {
      const next = new URLSearchParams(prev)
      next.set('task', task.key)
      return next
    })

  let body
  if (isPending)
    body = (
      <div className="flex flex-col gap-[5px]" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[38px] animate-pulse rounded-card bg-card shadow-row" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </div>
    )
  else if (isError) body = <p className="py-10 text-center text-muted">{t('app.error')}</p>
  else if (tasks.length === 0)
    body = filtered ? (
      <EmptyState icon={ListFilter} title={t('tasks.noMatchTitle')} text={t('tasks.noMatchText')} />
    ) : (
      <EmptyState icon={ListTodo} tone={project.color} title={t('tasks.emptyTitle')} text={t('tasks.emptyText')} />
    )
  else
    body = (
      <div className="animate-rise flex flex-col gap-[5px]">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} project={project} onOpen={open} />
        ))}
        <p className="mt-3 px-0.5 text-[11px] text-subtle tabular-nums">{t('tasks.count', { n: tasks.length })}</p>
      </div>
    )

  return (
    <div className="w-full max-w-[920px] pb-16">
      <FilterBar project={project} filters={filters} onChange={setFilters} />
      {body}
    </div>
  )
}
