import { useBoard } from '../api/hooks'
import { Board } from '../components/Board'
import { SprintHeader } from '../components/SprintHeader'
import { useT } from '../i18n'
import { useProject } from './ProjectLayout'

function Skeleton() {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(236px,1fr))] gap-4" aria-hidden>
      {[3, 2, 1, 2].map((n, c) => (
        <div key={c} className="flex flex-col gap-2">
          <div className="mb-1 h-3 w-20 animate-pulse rounded bg-chip" />
          {Array.from({ length: n }, (_, i) => (
            <div key={i} className="h-[74px] animate-pulse rounded-card bg-card shadow-row" style={{ animationDelay: `${(c + i) * 90}ms` }} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Board tab: active sprint header (if any) and the kanban columns. */
export default function ProjectBoard() {
  const t = useT()
  const project = useProject()
  const { data, isPending, isError } = useBoard(project.id)

  if (isPending) return <Skeleton />
  if (isError) return <p className="py-10 text-center text-muted">{t('app.error')}</p>
  return (
    // No transform animation here: it would become the containing block of the fixed drag overlay.
    <div>
      {/* The Complete dialog arrives with sprint planning (backlog). */}
      {data.sprint && <SprintHeader sprint={data.sprint} project={project} onComplete={() => {}} />}
      <Board tasks={data.tasks} sprint={data.sprint} project={project} />
    </div>
  )
}
