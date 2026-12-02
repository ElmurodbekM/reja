import { FolderSearch, Pencil } from 'lucide-react'
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router'
import { useProjects } from '../api/hooks'
import type { Project } from '../api/types'
import { EmptyState } from '../components/EmptyState'
import { useProjectDialog } from '../components/ProjectDialog'
import { useT, type TKey } from '../i18n'
import { projectIcon } from '../lib/projectIcons'

const TABS: { path: string; label: TKey }[] = [
  { path: 'board', label: 'project.tabBoard' },
  { path: 'backlog', label: 'project.tabBacklog' },
  { path: 'tasks', label: 'project.tabTasks' },
]

/** The project of the current `/p/:key/*` route (for pages rendered inside ProjectLayout). */
export const useProject = () => useOutletContext<{ project: Project }>().project

function NotFound() {
  const t = useT()
  return (
    <main className="mx-auto w-full max-w-[780px] px-4 sm:px-8">
      <EmptyState
        icon={FolderSearch}
        title={t('project.notFoundTitle')}
        text={t('project.notFoundText')}
        action={
          <Link
            to="/"
            className="inline-flex items-center rounded-lg bg-primary px-4 py-2.5 text-[13px] font-medium text-primary-fg shadow-card transition-[opacity,transform] hover:opacity-90 active:scale-[0.98]"
          >
            {t('project.backToToday')}
          </Link>
        }
      />
    </main>
  )
}

/** Project shell: tinted icon, name, Board / Backlog / All tasks tabs and the edit action. */
export default function ProjectLayout() {
  const t = useT()
  const { key = '' } = useParams()
  const openDialog = useProjectDialog()
  const { data: projects, isPending, isError } = useProjects()

  if (isPending) return <main className="flex-1" aria-busy />
  if (isError) return <p className="py-10 text-center text-muted">{t('app.error')}</p>
  const project = projects.find((p) => p.key === key.toUpperCase() && !p.archived)
  if (!project) return <NotFound />
  const Icon = projectIcon(project.icon)

  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col px-4 pt-5 sm:px-8 md:pt-8">
      <header className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="group/title flex min-w-0 items-center gap-2.5">
          <span
            className="flex size-7 shrink-0 items-center justify-center rounded-lg"
            style={{ background: `color-mix(in srgb, ${project.color} 14%, transparent)`, color: project.color }}
          >
            <Icon size={16} strokeWidth={2.25} aria-hidden />
          </span>
          <h1 className="truncate text-[19px] font-bold tracking-[-0.02em]">{project.name}</h1>
          <button
            type="button"
            onClick={() => openDialog('edit', project)}
            aria-label={t('project.editNamed', { name: project.name })}
            title={t('project.edit')}
            className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <Pencil size={13} />
          </button>
        </div>
        <nav aria-label={t('project.views')} className="flex gap-1 rounded-lg bg-chip p-[3px] text-[12px] max-sm:w-full">
          {TABS.map((tab) => (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={({ isActive }) =>
                `rounded-md px-3 py-1 whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 max-sm:flex-1 max-sm:text-center ${
                  isActive ? 'bg-active font-semibold text-fg shadow-active' : 'text-muted hover:text-fg'
                }`
              }
            >
              {t(tab.label)}
            </NavLink>
          ))}
        </nav>
      </header>
      <Outlet context={{ project }} />
    </main>
  )
}
