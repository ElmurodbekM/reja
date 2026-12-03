import { useState } from 'react'
import { useBoard } from '../api/hooks'
import { Board } from '../components/Board'
import { CompleteSprintDialog } from '../components/CompleteSprintDialog'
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
  const [completing, setCompleting] = useState(false)

  if (isPending) return <Skeleton />
  if (isError) return <p className="py-10 text-center text-muted">{t('app.error')}</p>
  return (
    // No transform animation here: it would become the containing block of the fixed drag overlay.
    <div>
      {data.sprint && <SprintHeader sprint={data.sprint} project={project} onComplete={() => setCompleting(true)} />}
      <Board tasks={data.tasks} sprint={data.sprint} project={project} />
      {completing && data.sprint && <CompleteSprintDialog sprint={data.sprint} project={project} onClose={() => setCompleting(false)} />}
    </div>
  )
}
