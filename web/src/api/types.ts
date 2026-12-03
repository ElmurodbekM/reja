export type Status = 'backlog' | 'todo' | 'in_progress' | 'done'
export type Project = { id: number; key: string; name: string; icon: string; color: string; sprintLengthDays: number; archived: boolean; nextNumber: number; createdAt: string; openCount: number /* tasks not done; derived, not exported */ }
export type Label = { id: number; name: string; color: string }
export type Subtask = { id: number; taskId: number; title: string; done: boolean; position: number }
export type Task = { id: number; projectId: number; key: string; number: number; title: string; description: string; status: Status; priority: 0 | 1 | 2 | 3 | 4; dueDate: string | null; sprintId: number | null; rank: string; labelIds: number[]; createdAt: string; updatedAt: string; closedAt: string | null }
export type TaskDetail = Task & { subtasks: Subtask[] }
export type Sprint = { id: number; projectId: number; number: number; name: string /* "" = default "Sprint N" rendered by UI */; goal: string; startDate: string | null; endDate: string | null; state: 'planned' | 'active' | 'completed'; taskCount: number; doneCount: number }

export type AuthState = { needsSetup: boolean; authenticated: boolean }
export type TodayData = { overdue: Task[]; dueToday: Task[]; inProgress: Task[] }
export type BoardData = { sprint: Sprint | null; tasks: Task[] }
export type TaskFilters = {
  status?: Status
  priority?: 0 | 1 | 2 | 3 | 4
  label?: number
  sprint?: number | 'backlog' | 'active'
  sort?: 'rank' | 'priority' | 'due' | 'created' | 'updated'
}
