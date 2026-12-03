import { Menu, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Outlet, useLocation, useSearchParams } from 'react-router'
import { useT } from '../i18n'
import { CommandsProvider } from './CommandPalette'
import { ProjectDialogProvider } from './ProjectDialog'
import { Sidebar } from './Sidebar'
import { TaskPanel } from './TaskPanel'

const DESKTOP = '(min-width: 768px)'

function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(DESKTOP)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(DESKTOP).matches,
  )
}

/** App shell: fixed sidebar on desktop, slide-in drawer below 768px. */
export function Layout() {
  const t = useT()
  const desktop = useIsDesktop()
  const [drawer, setDrawer] = useState(false)
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const open = drawer && !desktop
  // The task panel is modal: the shell behind it is inert while ?task is set.
  const panelOpen = params.has('task')

  // Close the drawer on navigation and on Escape.
  useEffect(() => setDrawer(false), [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <ProjectDialogProvider>
      <CommandsProvider>
        <div className="flex h-full" inert={panelOpen}>
          <div
            aria-hidden
            onClick={() => setDrawer(false)}
            className={`fixed inset-0 z-30 bg-overlay transition-opacity duration-200 md:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
          />
          <aside
            inert={!desktop && !open}
            className={`fixed inset-y-0 left-0 z-40 w-[272px] bg-sidebar transition-transform duration-200 ease-out md:static md:w-[232px] md:shrink-0 md:translate-x-0 ${open ? 'translate-x-0 shadow-pop' : '-translate-x-full'}`}
          >
            {open && (
              <button
                type="button"
                onClick={() => setDrawer(false)}
                aria-label={t('nav.closeMenu')}
                className="absolute top-3.5 right-3 flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-fg"
              >
                <X size={17} />
              </button>
            )}
            <Sidebar onNavigate={() => setDrawer(false)} />
          </aside>

          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-bg/85 px-3 backdrop-blur md:hidden">
              <button
                type="button"
                onClick={() => setDrawer(true)}
                aria-label={t('nav.openMenu')}
                aria-expanded={open}
                className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-fg"
              >
                <Menu size={19} />
              </button>
              <span className="text-[15px] font-extrabold tracking-[-0.03em]">reja</span>
            </header>
            <Outlet />
          </div>
        </div>
        <TaskPanel />
      </CommandsProvider>
    </ProjectDialogProvider>
  )
}
