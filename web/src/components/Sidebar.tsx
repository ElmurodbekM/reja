import { Pencil, Plus, Search, Settings, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { useProjects, useTasks, useToday } from '../api/hooks'
import type { Project } from '../api/types'
import { useT } from '../i18n'
import { projectIcon } from '../lib/projectIcons'
import { modKey } from '../lib/shortcuts'
import { useCommands } from './CommandPalette'
import { useProjectDialog } from './ProjectDialog'

const item =
  'group/item relative flex items-center gap-2.5 rounded-[7px] px-2.5 py-[6px] text-[13px] text-muted transition-[background-color,color,box-shadow] duration-150 hover:bg-hover hover:text-fg'
const itemActive = 'bg-active! text-fg font-semibold shadow-active'

function Count({ n, label }: { n: number | undefined; label?: string }) {
  if (n === undefined || n === 0) return null
  return (
    <span className="ml-auto text-[11px] font-normal text-subtle tabular-nums" aria-label={label}>
      {n}
    </span>
  )
}

function NavItem({ to, end, active, children, onNavigate }: { to: string; end?: boolean; active?: boolean; children: ReactNode; onNavigate?: () => void }) {
  return (
    <NavLink to={to} end={end} onClick={onNavigate} className={({ isActive }) => `${item} ${(active ?? isActive) ? itemActive : ''}`}>
      {children}
    </NavLink>
  )
}

function ProjectItem({ project, onNavigate }: { project: Project; onNavigate?: () => void }) {
  const t = useT()
  const openDialog = useProjectDialog()
  const { data: tasks } = useTasks(project.id)
  const open = tasks?.filter((x) => x.status !== 'done').length
  const Icon = projectIcon(project.icon)
  // Any tab of the project (board, backlog, all tasks) marks it active.
  const { pathname } = useLocation()
  const active = pathname.toUpperCase().startsWith(`/P/${project.key}/`)
  return (
    <div className="group/row relative">
      <NavItem to={`/p/${project.key}/board`} active={active} onNavigate={onNavigate}>
        <Icon size={15} strokeWidth={2.25} className="shrink-0" style={{ color: project.color }} aria-hidden />
        <span className="truncate">{project.name}</span>
        <span className="ml-auto transition-opacity group-hover/row:opacity-0 group-has-[button:focus-visible]/row:opacity-0">
          <Count n={open} label={open ? t('nav.openCount', { n: open }) : undefined} />
        </span>
      </NavItem>
      <button
        type="button"
        onClick={() => openDialog('edit', project)}
        aria-label={t('project.editNamed', { name: project.name })}
        title={t('project.edit')}
        className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-subtle opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100"
      >
        <Pencil size={12} />
      </button>
    </div>
  )
}

/** App navigation: Today, projects with open counts, new project, settings. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT()
  const openDialog = useProjectDialog()
  const { openPalette } = useCommands()
  const { data: projects } = useProjects()
  const { data: today } = useToday()
  const todayCount = today ? today.overdue.length + today.dueToday.length + today.inProgress.length : undefined
  const active = projects?.filter((p) => !p.archived) ?? []

  return (
    <nav aria-label={t('nav.label')} className="flex h-full flex-col gap-0.5 px-2.5 pt-4 pb-3">
      <div className="px-2.5 pb-4 text-[16px] font-extrabold tracking-[-0.03em]">reja</div>

      <button
        type="button"
        onClick={() => {
          onNavigate?.()
          openPalette()
        }}
        className={`${item} mb-1 cursor-pointer`}
      >
        <Search size={15} className="shrink-0" aria-hidden />
        {t('palette.search')}
        <kbd aria-hidden className="ml-auto rounded border border-line px-1 font-sans text-[10px] leading-4 text-subtle max-md:hidden">
          {modKey()} K
        </kbd>
      </button>

      <NavItem to="/" end onNavigate={onNavigate}>
        <Sun size={15} strokeWidth={2.25} className="shrink-0 text-[#e8a317]" aria-hidden />
        {t('today.title')}
        <Count n={todayCount} />
      </NavItem>

      <div className="mx-1.5 my-2.5 h-px bg-line" />
      <div className="px-2.5 pt-0.5 pb-1 text-[11px] font-semibold text-subtle">{t('nav.projects')}</div>

      <div className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1">
        {active.map((p) => (
          <ProjectItem key={p.id} project={p} onNavigate={onNavigate} />
        ))}
        <button type="button" onClick={() => openDialog('create')} className={`${item} cursor-pointer text-subtle`}>
          <Plus size={14} className="shrink-0" aria-hidden />
          {t('project.new')}
        </button>
      </div>

      <div className="mt-auto pt-3">
        <NavItem to="/settings" onNavigate={onNavigate}>
          <Settings size={15} className="shrink-0" aria-hidden />
          {t('nav.settings')}
        </NavItem>
      </div>
    </nav>
  )
}
