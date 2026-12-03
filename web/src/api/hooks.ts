import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from './client'
import { getLang, translate } from '../i18n'
import { toQuery } from '../lib/filters'
import { useLocalToday } from '../lib/useLocalToday'
import type { AuthState, BoardData, Label, Project, Sprint, Subtask, Task, TaskDetail, TaskFilters, TodayData } from './types'

export const keys = {
  auth: ['auth'] as const,
  projects: ['projects'] as const,
  labels: ['labels'] as const,
  today: (date: string) => ['today', date] as const,
  board: (projectId: number) => ['board', projectId] as const,
  tasks: (projectId: number, filters: TaskFilters) => ['tasks', projectId, filters] as const,
  task: (key: string) => ['task', key] as const,
  sprints: (projectId: number) => ['sprints', projectId] as const,
  // Under `projects`, so every project mutation refreshes it too.
  allProjects: ['projects', 'all'] as const,
  search: (q: string) => ['search', q] as const,
}

// ---- queries ----

export const useAuthState = () => useQuery({ queryKey: keys.auth, queryFn: () => api<AuthState>('GET', '/auth/state'), staleTime: Infinity })

export const useProjects = () => useQuery({ queryKey: keys.projects, queryFn: () => api<Project[]>('GET', '/projects') })

/** Every project including archived ones (Settings lists the archived ones). */
export const useAllProjects = () => useQuery({ queryKey: keys.allProjects, queryFn: () => api<Project[]>('GET', '/projects?archived=true') })

/** Task search for the command palette; keeps showing the previous results while the next ones load. */
export const useSearch = (q: string) =>
  useQuery({
    queryKey: keys.search(q),
    queryFn: () => api<Task[]>('GET', `/search?q=${encodeURIComponent(q)}`),
    enabled: q !== '',
    placeholderData: keepPreviousData,
  })

export const useLabels = () => useQuery({ queryKey: keys.labels, queryFn: () => api<Label[]>('GET', '/labels') })

/**
 * Today's groups for the local date. The date is re-read on focus/visibility (a new date is a new
 * query key, so it loads at once), and the view also refetches on focus.
 */
export function useToday() {
  const date = useLocalToday()
  return useQuery({ queryKey: keys.today(date), queryFn: () => api<TodayData>('GET', `/today?date=${date}`), refetchOnWindowFocus: true })
}

export const useBoard = (id: number) =>
  useQuery({ queryKey: keys.board(id), queryFn: () => api<BoardData>('GET', `/projects/${id}/board`), enabled: id > 0 })

export function useTasks(id: number, filters: TaskFilters = {}) {
  const q = toQuery(filters)
  return useQuery({
    queryKey: keys.tasks(id, filters),
    queryFn: () => api<Task[]>('GET', `/projects/${id}/tasks${q ? `?${q}` : ''}`),
    enabled: id > 0,
  })
}

export const useTask = (key: string | null) =>
  useQuery({ queryKey: keys.task(key ?? ''), queryFn: () => api<TaskDetail>('GET', `/tasks/${key}`), enabled: !!key })

export const useSprints = (id: number) =>
  useQuery({ queryKey: keys.sprints(id), queryFn: () => api<Sprint[]>('GET', `/projects/${id}/sprints`), enabled: id > 0 })

// ---- mutations ----

// Any task/sprint change can affect every task-derived view, so invalidate them together.
function invalidateWork(qc: QueryClient) {
  for (const k of ['tasks', 'task', 'board', 'today', 'sprints', 'projects', 'search']) qc.invalidateQueries({ queryKey: [k] })
}

function useWorkMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateWork(qc) })
}

export function useCreateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { key: string; name: string; icon?: string; color?: string; sprintLengthDays?: number }) => api<Project>('POST', '/projects', b),
    onSuccess: () => invalidateWork(qc),
  })
}

export function useUpdateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...b }: { id: number } & Partial<Pick<Project, 'name' | 'icon' | 'color' | 'sprintLengthDays' | 'archived'>>) =>
      api<Project>('PATCH', `/projects/${id}`, b),
    // Archiving changes Today, search and boards too; invalidateWork covers projects as well.
    onSuccess: () => invalidateWork(qc),
  })
}

export type TaskCreate = { projectId: number; title: string; description?: string; status?: Task['status']; priority?: Task['priority']; dueDate?: string | null; sprintId?: number | null; labelIds?: number[] }
export const useCreateTask = () => useWorkMutation(({ projectId, ...b }: TaskCreate) => api<Task>('POST', `/projects/${projectId}/tasks`, b))

export type TaskPatch = { id: number } & Partial<Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'dueDate' | 'sprintId' | 'labelIds'>>

// Caches that hold copies of a task and get the optimistic patch.
const TASK_CACHES = ['today', 'tasks', 'board', 'task'] as const

function patchList<T>(list: T[], id: number, patch: Partial<Task>): T[] {
  const i = list.findIndex((x) => (x as Task | null)?.id === id)
  if (i < 0) return list
  const out = [...list]
  out[i] = { ...list[i], ...patch }
  return out
}

/**
 * Returns cached `data` with task `id` merged with `patch`. Only task-shaped caches are touched:
 * a Task[] list, a task detail (its subtasks are never patched), Today groups and board data.
 */
export function patchTaskIn<T>(data: T, id: number, patch: Partial<Task>): T {
  if (!data || typeof data !== 'object') return data
  if (Array.isArray(data)) return patchList(data, id, patch) as T
  const obj = data as Record<string, unknown>
  if ('key' in obj && 'status' in obj) return (obj.id === id ? { ...obj, ...patch } : data) as T
  let changed = false
  const out: Record<string, unknown> = { ...obj }
  for (const k of ['overdue', 'dueToday', 'inProgress', 'tasks'] as const) {
    const v = obj[k]
    if (!Array.isArray(v)) continue
    out[k] = patchList(v, id, patch)
    if (out[k] !== v) changed = true
  }
  return (changed ? out : data) as T
}

/**
 * PATCH a task with an optimistic cache update: every cached copy changes at once,
 * the snapshot is restored on error, and caches are refetched when it settles
 * (the mutation stays pending until the refetch lands, so the UI never flashes back).
 */
export function useUpdateTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...b }: TaskPatch) => api<Task>('PATCH', `/tasks/${id}`, b),
    onMutate: async ({ id, ...fields }) => {
      const caches = [...TASK_CACHES, 'projects'] as const
      await Promise.all(caches.map((k) => qc.cancelQueries({ queryKey: [k] })))
      const snapshot = caches.flatMap((k) => qc.getQueriesData({ queryKey: [k] }))
      const before = findCachedTask(qc, id)
      // Status and sprint changes follow the same server rules as a move.
      const patch = { ...fields, ...movePatch(fields, before, cachedCompletedSprint(qc)) }
      for (const k of TASK_CACHES) qc.setQueriesData({ queryKey: [k] }, (d: unknown) => patchTaskIn(d, id, patch))
      recountCachedProjects(qc, before, patch)
      return { snapshot }
    },
    onError: (_e, _v, ctx) => ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSettled: () => Promise.all(['tasks', 'task', 'board', 'today', 'sprints', 'projects'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  })
}

export type TaskMove = { id: number; status?: Task['status']; sprintId?: number | null; beforeId?: number; afterId?: number }

/**
 * Applies a move to a rank-ordered task list: the task takes the new status/sprint and lands
 * right after `beforeId` (or right before `afterId`); without neighbors it keeps its place.
 * Board columns are status-filtered views of this one list, so their order stays consistent.
 */
export function applyMove(list: Task[], { id, beforeId, afterId, ...patch }: TaskMove): Task[] {
  const from = list.findIndex((t) => t.id === id)
  if (from < 0) return list
  const out = [...list]
  const [moved] = out.splice(from, 1)
  const item = { ...moved, ...patch }
  const anchor = beforeId ?? afterId
  const at = anchor === undefined ? -1 : out.findIndex((t) => t.id === anchor)
  if (at < 0) out.splice(from, 0, item)
  else out.splice(beforeId !== undefined ? at + 1 : at, 0, item)
  return out
}

/** A move applied to a cached task list: rank-ordered lists are reordered, others only patched. */
export function moveInTaskList(list: Task[], filters: TaskFilters | undefined, move: TaskMove): Task[] {
  if (!filters?.sort || filters.sort === 'rank') return applyMove(list, move)
  const { id, status, sprintId } = move
  return patchTaskIn(list, id, { ...(status !== undefined ? { status } : {}), ...(sprintId !== undefined ? { sprintId } : {}) })
}

type Placement = Pick<Task, 'sprintId' | 'status'>

/** A sprint's task/done counts after a task goes from `before` to `after` (sprint and status). */
export function recountSprint(sprint: Sprint, before: Placement, after: Placement): Sprint {
  const weight = (p: Placement) => (p.sprintId === sprint.id ? [1, p.status === 'done' ? 1 : 0] : [0, 0])
  const [t0, d0] = weight(before)
  const [t1, d1] = weight(after)
  if (t0 === t1 && d0 === d1) return sprint
  return { ...sprint, taskCount: sprint.taskCount + t1 - t0, doneCount: sprint.doneCount + d1 - d0 }
}

/** Project lists with the open-task count of `projectId` adjusted for a task going from `before` to `after` status. */
export function recountProjects(projects: Project[], projectId: number, before: Task['status'], after: Task['status']): Project[] {
  const delta = (before === 'done' ? 1 : 0) - (after === 'done' ? 1 : 0)
  if (delta === 0) return projects
  return projects.map((p) => (p.id === projectId ? { ...p, openCount: Math.max(0, p.openCount + delta) } : p))
}

/** Applies recountProjects to every cached project list (sidebar counts update with the task). */
function recountCachedProjects(qc: QueryClient, before: Task | undefined, patch: Partial<Task>) {
  if (!before || patch.status === undefined) return
  qc.setQueriesData<Project[]>({ queryKey: ['projects'] }, (d) => (Array.isArray(d) ? recountProjects(d, before.projectId, before.status, patch.status!) : d))
}

/** The cached copy of task `id` (from any task list, board data, Today groups or a task detail), if there is one. */
function findCachedTask(qc: QueryClient, id: number): Task | undefined {
  for (const k of TASK_CACHES) {
    for (const [, d] of qc.getQueriesData<Task[] | BoardData | TodayData | TaskDetail>({ queryKey: [k] })) {
      if (!d) continue
      const lists = Array.isArray(d) ? [d] : 'key' in d ? [[d]] : 'tasks' in d ? [d.tasks] : [d.overdue, d.dueToday, d.inProgress]
      for (const list of lists) {
        const t = list?.find((x) => x.id === id)
        if (t) return t
      }
    }
  }
  return undefined
}

/** A lookup over cached sprint lists: is sprint `id` known to be completed? Unknown sprints are not. */
export function isCompletedSprint(lists: (Sprint[] | undefined)[]): (id: number) => boolean {
  const done = new Set(lists.flatMap((l) => l ?? []).filter((s) => s.state === 'completed').map((s) => s.id))
  return (id) => done.has(id)
}

const cachedCompletedSprint = (qc: QueryClient) => isCompletedSprint(qc.getQueriesData<Sprint[]>({ queryKey: ['sprints'] }).map(([, d]) => d))

/**
 * The task fields a move (or a status/sprint patch) changes, for optimistic caches. Mirrors the
 * server rules: a backlog-status task getting a sprint becomes "todo" (unless the move sets a
 * status itself), and a task leaving "done" while in a completed sprint returns to the backlog
 * (unless the move sets a sprint itself).
 */
export function movePatch(
  move: Pick<TaskMove, 'status' | 'sprintId'>,
  before: (Pick<Task, 'status'> & Partial<Pick<Task, 'sprintId'>>) | undefined,
  completedSprint: (id: number) => boolean = () => false,
): Partial<Task> {
  const patch: Partial<Task> = {}
  if (move.status !== undefined) patch.status = move.status
  if (move.sprintId !== undefined) patch.sprintId = move.sprintId
  if (move.sprintId != null && move.status === undefined && before?.status === 'backlog') patch.status = 'todo'
  const reopened = before?.status === 'done' && move.status !== undefined && move.status !== 'done'
  if (reopened && move.sprintId === undefined && before.sprintId != null && completedSprint(before.sprintId)) patch.sprintId = null
  return patch
}

const MOVE_KEY = ['moveTask'] as const
const MOVE_CACHES = [...TASK_CACHES, 'sprints', 'projects'] as const

/**
 * Moves a task (status, sprint, position) optimistically: board data and rank-ordered task lists
 * are reordered, other cached copies patched, and sprint counts adjusted at once; on error the
 * snapshot is restored and an error toast shown. Moves run one at a time in order, and caches are
 * refetched only after the last queued move settles, so a refetch never briefly undoes a move
 * that is still waiting.
 */
export function useMoveTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: MOVE_KEY,
    scope: { id: 'moveTask' },
    mutationFn: ({ id, ...b }: TaskMove) => api<Task>('POST', `/tasks/${id}/move`, b),
    onMutate: async (move) => {
      await Promise.all(MOVE_CACHES.map((k) => qc.cancelQueries({ queryKey: [k] })))
      const snapshot = MOVE_CACHES.flatMap((k) => qc.getQueriesData({ queryKey: [k] }))
      const before = findCachedTask(qc, move.id)
      const patch = movePatch(move, before, cachedCompletedSprint(qc))
      // The move as the caches see it: with the status the server will derive.
      const effective: TaskMove = { ...move, ...(patch.status !== undefined ? { status: patch.status } : {}), ...(patch.sprintId !== undefined ? { sprintId: patch.sprintId } : {}) }
      const recount = (s: Sprint) => (before ? recountSprint(s, before, { ...before, ...patch }) : s)
      qc.setQueriesData<BoardData>({ queryKey: ['board'] }, (d) => (d ? { ...d, sprint: d.sprint && recount(d.sprint), tasks: applyMove(d.tasks, effective) } : d))
      for (const [key, d] of qc.getQueriesData<Task[]>({ queryKey: ['tasks'] })) {
        if (d) qc.setQueryData(key, moveInTaskList(d, key[2] as TaskFilters | undefined, effective))
      }
      qc.setQueriesData<Sprint[]>({ queryKey: ['sprints'] }, (d) => d?.map(recount))
      for (const k of ['today', 'task'] as const) qc.setQueriesData({ queryKey: [k] }, (d: unknown) => patchTaskIn(d, move.id, patch))
      recountCachedProjects(qc, before, patch)
      return { snapshot }
    },
    // Mutation-level, not per-mutate: TanStack only runs mutate() callbacks for an observer's
    // latest call, so a failing earlier move of a quick sequence would roll back silently.
    onError: (_e, _v, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data))
      toast.error(translate(getLang(), 'app.error'))
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: MOVE_KEY }) > 1) return
      return Promise.all(['tasks', 'task', 'board', 'today', 'sprints', 'projects'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    },
  })
}

export const useDeleteTask = () => useWorkMutation((id: number) => api<void>('DELETE', `/tasks/${id}`))

export type SubtaskPatch = { id: number; title?: string; done?: boolean; position?: number }

/** Applies a subtask patch to a list; a `position` change moves the item and renumbers the rest. */
export function applySubtaskPatch(list: Subtask[], { id, ...patch }: SubtaskPatch): Subtask[] {
  const from = list.findIndex((s) => s.id === id)
  if (from < 0) return list
  const out = [...list]
  const [item] = out.splice(from, 1)
  const to = patch.position === undefined ? from : Math.min(Math.max(patch.position, 0), out.length)
  out.splice(to, 0, { ...item, ...patch })
  return out.map((s, i) => (s.position === i ? s : { ...s, position: i }))
}

/**
 * Subtask mutations for the task detail cached under `taskKey`. Update and delete are optimistic
 * (snapshot restored on error); create appends the server's subtask. Requests for one task run
 * in order. All refetch when settled.
 */
export function useSubtaskMutations(taskKey: string) {
  const qc = useQueryClient()
  const detail = keys.task(taskKey)
  const settle = () => Promise.all(['tasks', 'task', 'board', 'today'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const setSubtasks = (fn: (s: Subtask[]) => Subtask[]) =>
    qc.setQueryData<TaskDetail>(detail, (d) => (d ? { ...d, subtasks: fn(d.subtasks) } : d))
  async function optimistic(fn: (s: Subtask[]) => Subtask[]) {
    await qc.cancelQueries({ queryKey: detail })
    const prev = qc.getQueryData<TaskDetail>(detail)
    setSubtasks(fn)
    return { prev }
  }
  const rollback = (_e: unknown, _v: unknown, ctx?: { prev?: TaskDetail }) => ctx?.prev && qc.setQueryData(detail, ctx.prev)
  // One queue per task: requests run in order (e.g. two quick reorders), while onMutate still applies at once.
  const scope = { id: `subtasks:${taskKey}` }

  return {
    create: useMutation({
      scope,
      mutationFn: ({ taskId, title }: { taskId: number; title: string }) => api<Subtask>('POST', `/tasks/${taskId}/subtasks`, { title }),
      onSuccess: (st) => setSubtasks((s) => [...s, st]),
      onSettled: settle,
    }),
    update: useMutation({
      scope,
      mutationFn: ({ id, ...b }: SubtaskPatch) => api<Subtask>('PATCH', `/subtasks/${id}`, b),
      onMutate: (v) => optimistic((s) => applySubtaskPatch(s, v)),
      onError: rollback,
      onSettled: settle,
    }),
    remove: useMutation({
      scope,
      mutationFn: (id: number) => api<void>('DELETE', `/subtasks/${id}`),
      onMutate: (id) => optimistic((s) => s.filter((x) => x.id !== id).map((x, i) => ({ ...x, position: i }))),
      onError: rollback,
      onSettled: settle,
    }),
  }
}

export function useSprintMutations() {
  return {
    create: useWorkMutation(({ projectId, ...b }: { projectId: number; name?: string; goal?: string }) => api<Sprint>('POST', `/projects/${projectId}/sprints`, b)),
    update: useWorkMutation(({ id, ...b }: { id: number; name?: string; goal?: string; startDate?: string | null; endDate?: string | null }) => api<Sprint>('PATCH', `/sprints/${id}`, b)),
    remove: useWorkMutation((id: number) => api<void>('DELETE', `/sprints/${id}`)),
    start: useWorkMutation(({ id, ...b }: { id: number; today: string; startDate?: string; endDate?: string }) => api<Sprint>('POST', `/sprints/${id}/start`, b)),
    complete: useWorkMutation(({ id, ...b }: { id: number; today: string; carryOver: 'next' | 'backlog' }) =>
      api<{ completed: Sprint; next: Sprint | null }>('POST', `/sprints/${id}/complete`, b)),
  }
}

export function useLabelMutations() {
  const qc = useQueryClient()
  const onSuccess = () => {
    qc.invalidateQueries({ queryKey: keys.labels })
    invalidateWork(qc)
  }
  return {
    create: useMutation({ mutationFn: (b: { name: string; color: string }) => api<Label>('POST', '/labels', b), onSuccess }),
    update: useMutation({ mutationFn: ({ id, ...b }: { id: number; name?: string; color?: string }) => api<Label>('PATCH', `/labels/${id}`, b), onSuccess }),
    remove: useMutation({ mutationFn: (id: number) => api<void>('DELETE', `/labels/${id}`), onSuccess }),
  }
}

// ---- account and data ----

/**
 * Signs out. The auth query never goes stale on its own (staleTime Infinity), so it is set to
 * "signed out" right away: the boot gate then routes to /login. Everything else is dropped.
 */
export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    // A 401 means the session was already gone (expired, or signed out elsewhere): signed out.
    mutationFn: () =>
      api<void>('POST', '/auth/logout').catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) throw e
      }),
    onSuccess: () => {
      qc.setQueryData<AuthState>(keys.auth, { needsSetup: false, authenticated: false })
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.auth[0] })
    },
  })
}

/** Changes the password; the server signs out every other session, so auth state is re-read. */
export function useChangePassword() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { current: string; new: string }) => api<void>('POST', '/auth/password', b),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.auth }),
  })
}

/** Replaces all data with an export document, then resets every cached view to refetch it. */
export function useImportData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (doc: unknown) => api<void>('POST', '/import', doc),
    onSuccess: () => qc.resetQueries({ predicate: (q) => q.queryKey[0] !== keys.auth[0] }),
  })
}
