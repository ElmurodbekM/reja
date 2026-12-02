import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from './client'
import { localToday } from '../lib/dates'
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
}

// ---- queries ----

export const useAuthState = () => useQuery({ queryKey: keys.auth, queryFn: () => api<AuthState>('GET', '/auth/state'), staleTime: Infinity })

export const useProjects = () => useQuery({ queryKey: keys.projects, queryFn: () => api<Project[]>('GET', '/projects') })

export const useLabels = () => useQuery({ queryKey: keys.labels, queryFn: () => api<Label[]>('GET', '/labels') })

export function useToday() {
  const date = localToday()
  return useQuery({ queryKey: keys.today(date), queryFn: () => api<TodayData>('GET', `/today?date=${date}`) })
}

export const useBoard = (id: number) =>
  useQuery({ queryKey: keys.board(id), queryFn: () => api<BoardData>('GET', `/projects/${id}/board`), enabled: id > 0 })

export function useTasks(id: number, filters: TaskFilters = {}) {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(filters)) if (v !== undefined) qs.set(k, String(v))
  const q = qs.toString()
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
  for (const k of ['tasks', 'task', 'board', 'today', 'sprints', 'projects']) qc.invalidateQueries({ queryKey: [k] })
}

function useWorkMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateWork(qc) })
}

export function useCreateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { key: string; name: string; icon?: string; color?: string; sprintLengthDays?: number }) => api<Project>('POST', '/projects', b),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.projects }),
  })
}

export function useUpdateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...b }: { id: number } & Partial<Pick<Project, 'name' | 'icon' | 'color' | 'sprintLengthDays' | 'archived'>>) =>
      api<Project>('PATCH', `/projects/${id}`, b),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.projects }),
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
    onMutate: async ({ id, ...patch }) => {
      await Promise.all(TASK_CACHES.map((k) => qc.cancelQueries({ queryKey: [k] })))
      const snapshot = TASK_CACHES.flatMap((k) => qc.getQueriesData({ queryKey: [k] }))
      for (const k of TASK_CACHES) qc.setQueriesData({ queryKey: [k] }, (d: unknown) => patchTaskIn(d, id, patch))
      return { snapshot }
    },
    onError: (_e, _v, ctx) => ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSettled: () => Promise.all(['tasks', 'task', 'board', 'today', 'sprints', 'projects'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  })
}

export type TaskMove = { id: number; status?: Task['status']; sprintId?: number | null; beforeId?: number; afterId?: number }
export const useMoveTask = () => useWorkMutation(({ id, ...b }: TaskMove) => api<Task>('POST', `/tasks/${id}/move`, b))

export const useDeleteTask = () => useWorkMutation((id: number) => api<void>('DELETE', `/tasks/${id}`))

export function useSubtaskMutations() {
  return {
    create: useWorkMutation(({ taskId, title }: { taskId: number; title: string }) => api<Subtask>('POST', `/tasks/${taskId}/subtasks`, { title })),
    update: useWorkMutation(({ id, ...b }: { id: number; title?: string; done?: boolean; position?: number }) => api<Subtask>('PATCH', `/subtasks/${id}`, b)),
    remove: useWorkMutation((id: number) => api<void>('DELETE', `/subtasks/${id}`)),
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
