import { useId, useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '../api/client'
import { useSprintMutations, useSprints } from '../api/hooks'
import type { Project, Sprint } from '../api/types'
import { useT } from '../i18n'
import { addDays, localToday } from '../lib/dates'
import { FormDialog, fieldCls, labelCls } from './Dialog'
import { sprintName } from './SprintHeader'

type FieldsProps = {
  start: string
  end: string
  goal: string
  required: boolean
  /** Focus the start date when the dialog opens. */
  autoFocus?: boolean
  onStart: (v: string) => void
  onEnd: (v: string) => void
  onGoal: (v: string) => void
}

/** Start / end date pickers and the goal textarea, shared by the start and edit dialogs. */
function SprintFields({ start, end, goal, required, autoFocus, onStart, onEnd, onGoal }: FieldsProps) {
  const t = useT()
  const id = useId()
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-start`} className={labelCls}>
            {t('sprint.startDate')}
          </label>
          <input id={`${id}-start`} type="date" data-autofocus={autoFocus || undefined} required={required} value={start} onChange={(e) => onStart(e.target.value)} className={`${fieldCls} tabular-nums`} />
        </div>
        <div>
          <label htmlFor={`${id}-end`} className={labelCls}>
            {t('sprint.endDate')}
          </label>
          <input
            id={`${id}-end`}
            type="date"
            required={required}
            min={start || undefined}
            value={end}
            onChange={(e) => onEnd(e.target.value)}
            className={`${fieldCls} tabular-nums`}
          />
        </div>
      </div>
      <div className="mt-4">
        <label htmlFor={`${id}-goal`} className={labelCls}>
          {t('sprint.goal')}
        </label>
        <textarea
          id={`${id}-goal`}
          rows={2}
          maxLength={500}
          value={goal}
          placeholder={t('sprint.goalPlaceholder')}
          onChange={(e) => onGoal(e.target.value)}
          className={`${fieldCls} resize-none leading-snug`}
        />
      </div>
    </>
  )
}

type Props = { sprint: Sprint; project: Project; onClose: () => void; /** Called after a successful start, e.g. to move focus. */ onStarted?: () => void }

/**
 * Starts a planned sprint. Dates are prefilled with the sprint's own dates when it has them,
 * else today … today + sprint length − 1; moving the start shifts an untouched end along.
 * Another active sprint (409) gets a clear message.
 */
export function StartSprintDialog({ sprint, project, onClose, onStarted }: Props) {
  const t = useT()
  const { update, start: startSprint } = useSprintMutations()
  const { refetch: refetchSprints } = useSprints(project.id)
  const today = localToday()
  const span = Math.max(project.sprintLengthDays, 1) - 1
  const own = sprint.startDate && sprint.endDate
  const [start, setStart] = useState(own ? sprint.startDate! : today)
  const [end, setEnd] = useState(own ? sprint.endDate! : addDays(today, span))
  const [endTouched, setEndTouched] = useState(false)
  const [goal, setGoal] = useState(sprint.goal)
  const [error, setError] = useState<string | null>(null)
  const name = sprintName(sprint, t)

  async function submit() {
    setError(null)
    if (end < start) {
      setError(t('sprint.datesInvalid'))
      return false
    }
    try {
      if (goal.trim() !== sprint.goal) await update.mutateAsync({ id: sprint.id, goal: goal.trim() })
      await startSprint.mutateAsync({ id: sprint.id, today, startDate: start, endDate: end })
      toast(t('sprint.started', { name }))
      onStarted?.()
      return true
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) {
        setError(t('app.error'))
        return false
      }
      // 409 means another sprint is active, or this one is no longer planned: tell them apart on fresh data.
      const { data } = await refetchSprints()
      const otherActive = data?.some((s) => s.state === 'active' && s.id !== sprint.id) ?? false
      setError(t(otherActive ? 'sprint.anotherActive' : 'sprint.conflict'))
      return false
    }
  }

  return (
    <FormDialog
      title={t('sprint.startTitle', { name })}
      submitLabel={t('sprint.startButton')}
      busy={update.isPending || startSprint.isPending}
      error={error}
      onSubmit={submit}
      onClose={onClose}
    >
      <SprintFields
        required
        autoFocus
        start={start}
        end={end}
        goal={goal}
        onStart={(v) => {
          setStart(v)
          if (!endTouched && v) setEnd(addDays(v, span))
        }}
        onEnd={(v) => {
          setEndTouched(true)
          setEnd(v)
        }}
        onGoal={setGoal}
      />
    </FormDialog>
  )
}

/** Edits a planned sprint: name (empty = the default "Sprint N"), goal and optional dates. */
export function EditSprintDialog({ sprint, onClose }: Omit<Props, 'project'>) {
  const t = useT()
  const id = useId()
  const { update } = useSprintMutations()
  const [name, setName] = useState(sprint.name)
  const [start, setStart] = useState(sprint.startDate ?? '')
  const [end, setEnd] = useState(sprint.endDate ?? '')
  const [goal, setGoal] = useState(sprint.goal)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    if (start && end && end < start) {
      setError(t('sprint.datesInvalid'))
      return false
    }
    try {
      await update.mutateAsync({ id: sprint.id, name: name.trim(), goal: goal.trim(), startDate: start || null, endDate: end || null })
      return true
    } catch {
      setError(t('app.error'))
      return false
    }
  }

  return (
    <FormDialog title={t('sprint.edit')} submitLabel={t('common.save')} busy={update.isPending} error={error} onSubmit={submit} onClose={onClose}>
      <div className="mb-4">
        <label htmlFor={`${id}-name`} className={labelCls}>
          {t('sprint.name')}
        </label>
        <input
          id={`${id}-name`}
          data-autofocus
          maxLength={80}
          value={name}
          placeholder={t('sprint.default', { n: sprint.number })}
          onChange={(e) => setName(e.target.value)}
          className={fieldCls}
        />
      </div>
      <SprintFields required={false} start={start} end={end} goal={goal} onStart={setStart} onEnd={setEnd} onGoal={setGoal} />
    </FormDialog>
  )
}
