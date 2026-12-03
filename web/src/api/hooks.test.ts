import { describe, expect, it } from 'vitest'
import { applyMove, applySubtaskPatch, isCompletedSprint, moveInTaskList, movePatch, patchTaskIn, recountProjects, recountSprint } from './hooks'
import type { Project, Sprint, Subtask, Task } from './types'

const task = (id: number, status: Task['status'] = 'todo') => ({ id, key: `ELM-${id}`, status }) as Task

describe('patchTaskIn', () => {
  it('patches a task inside Today groups and leaves others untouched', () => {
    const today = { overdue: [task(1)], dueToday: [task(2), task(3)], inProgress: [] }
    const out = patchTaskIn(today, 2, { status: 'done' })
    expect(out.dueToday[0].status).toBe('done')
    expect(out.dueToday[1]).toBe(today.dueToday[1])
    expect(out.overdue).toBe(today.overdue)
  })
  it('patches lists, board data and a task detail', () => {
    expect(patchTaskIn([task(1), task(2)], 1, { status: 'done' })[0].status).toBe('done')
    expect(patchTaskIn({ sprint: null, tasks: [task(5)] }, 5, { priority: 3 }).tasks[0].priority).toBe(3)
    expect(patchTaskIn(task(7), 7, { title: 'x' }).title).toBe('x')
  })
  it('returns the same object when the task is absent', () => {
    const data = { overdue: [task(1)], dueToday: [], inProgress: [] }
    expect(patchTaskIn(data, 99, { status: 'done' })).toBe(data)
    expect(patchTaskIn(undefined, 1, { status: 'done' })).toBeUndefined()
  })
  it('never patches subtasks of a task detail, even with a colliding id', () => {
    const detail = { ...task(1), subtasks: [{ id: 2, taskId: 1, title: 'sub', done: false, position: 0 }] }
    const out = patchTaskIn(detail, 2, { title: 'patched' })
    expect(out).toBe(detail)
    expect(out.subtasks[0].title).toBe('sub')
  })
})

const sub = (id: number, position: number): Subtask => ({ id, taskId: 1, title: `s${id}`, done: false, position })

describe('applySubtaskPatch', () => {
  const list = [sub(1, 0), sub(2, 1), sub(3, 2)]
  it('moves an item to a new position and renumbers', () => {
    const out = applySubtaskPatch(list, { id: 3, position: 0 })
    expect(out.map((s) => s.id)).toEqual([3, 1, 2])
    expect(out.map((s) => s.position)).toEqual([0, 1, 2])
  })
  it('clamps positions past the end', () => {
    expect(applySubtaskPatch(list, { id: 1, position: 99 }).map((s) => s.id)).toEqual([2, 3, 1])
  })
  it('patches fields in place without moving', () => {
    const out = applySubtaskPatch(list, { id: 2, done: true })
    expect(out.map((s) => s.id)).toEqual([1, 2, 3])
    expect(out[1].done).toBe(true)
    expect(out[0]).toBe(list[0])
  })
  it('returns the list unchanged for an unknown id', () => {
    expect(applySubtaskPatch(list, { id: 9, done: true })).toBe(list)
  })
})

describe('applyMove', () => {
  const list = () => [task(1), task(2), task(3), task(4)]
  const ids = (l: { id: number }[]) => l.map((x) => x.id)

  it('places the task right after beforeId', () => {
    expect(ids(applyMove(list(), { id: 4, beforeId: 1, afterId: 2 }))).toEqual([1, 4, 2, 3])
    expect(ids(applyMove(list(), { id: 1, beforeId: 3 }))).toEqual([2, 3, 1, 4])
  })
  it('places the task right before afterId when it is the first in its column', () => {
    expect(ids(applyMove(list(), { id: 3, afterId: 1 }))).toEqual([3, 1, 2, 4])
  })
  it('changes status (and sprint) and keeps the position when there are no neighbors', () => {
    const out = applyMove(list(), { id: 2, status: 'in_progress', sprintId: 9 })
    expect(ids(out)).toEqual([1, 2, 3, 4])
    expect(out[1]).toMatchObject({ status: 'in_progress', sprintId: 9 })
  })
  it('returns the same list for an unknown task', () => {
    const l = list()
    expect(applyMove(l, { id: 99, beforeId: 1 })).toBe(l)
  })
})

describe('moveInTaskList', () => {
  const list = [task(1), task(2), task(3)]
  const ids = (l: { id: number }[]) => l.map((x) => x.id)
  it('reorders rank-ordered lists (no sort, or sort=rank)', () => {
    expect(ids(moveInTaskList(list, {}, { id: 3, afterId: 1, sprintId: 5 }))).toEqual([3, 1, 2])
    expect(moveInTaskList(list, { sort: 'rank' }, { id: 3, afterId: 1, sprintId: 5 })[0].sprintId).toBe(5)
  })
  it('only patches lists sorted by something else', () => {
    const out = moveInTaskList(list, { sort: 'priority' }, { id: 3, afterId: 1, sprintId: 5 })
    expect(ids(out)).toEqual([1, 2, 3])
    expect(out[2].sprintId).toBe(5)
  })
})

describe('recountSprint', () => {
  const s = { id: 7, taskCount: 3, doneCount: 1 } as Sprint
  it('counts a task moving in and out of the sprint', () => {
    expect(recountSprint(s, { sprintId: null, status: 'todo' }, { sprintId: 7, status: 'todo' })).toMatchObject({ taskCount: 4, doneCount: 1 })
    expect(recountSprint(s, { sprintId: 7, status: 'done' }, { sprintId: null, status: 'done' })).toMatchObject({ taskCount: 2, doneCount: 0 })
  })
  it('counts a task finished or reopened inside the sprint', () => {
    expect(recountSprint(s, { sprintId: 7, status: 'todo' }, { sprintId: 7, status: 'done' })).toMatchObject({ taskCount: 3, doneCount: 2 })
    expect(recountSprint(s, { sprintId: 7, status: 'done' }, { sprintId: 7, status: 'in_progress' })).toMatchObject({ taskCount: 3, doneCount: 0 })
  })
  it('returns the same sprint when nothing changes for it', () => {
    expect(recountSprint(s, { sprintId: 1, status: 'todo' }, { sprintId: 2, status: 'done' })).toBe(s)
  })
})

describe('movePatch', () => {
  // Mirrors the server: a backlog-status task that gets a sprint becomes "todo".
  it.each([
    { name: 'backlog task into a sprint becomes todo', move: { id: 1, sprintId: 7 }, before: 'backlog' as const, want: { sprintId: 7, status: 'todo' } },
    { name: 'in-progress task into a sprint keeps its status', move: { id: 1, sprintId: 7 }, before: 'in_progress' as const, want: { sprintId: 7 } },
    { name: 'back to the backlog leaves the status unchanged', move: { id: 1, sprintId: null }, before: 'todo' as const, want: { sprintId: null } },
    { name: 'an explicit status wins', move: { id: 1, sprintId: 7, status: 'done' as const }, before: 'backlog' as const, want: { sprintId: 7, status: 'done' } },
    { name: 'reorder only: empty patch', move: { id: 1, beforeId: 2 }, before: 'backlog' as const, want: {} },
    { name: 'unknown cached task: no status guess', move: { id: 1, sprintId: 7 }, before: undefined, want: { sprintId: 7 } },
  ])('$name', ({ move, before, want }) => {
    expect(movePatch(move, before && { status: before })).toEqual(want)
  })
})

describe('movePatch with completed sprints', () => {
  // Mirrors the server: a task that leaves done while in a completed sprint returns to the backlog.
  const completed = (id: number) => id === 3
  it.each([
    { name: 'reopened task leaves a completed sprint', move: { id: 1, status: 'todo' as const }, before: { status: 'done' as const, sprintId: 3 }, want: { status: 'todo', sprintId: null } },
    { name: 'reopened task stays in an open sprint', move: { id: 1, status: 'in_progress' as const }, before: { status: 'done' as const, sprintId: 4 }, want: { status: 'in_progress' } },
    { name: 'a task already open is not moved', move: { id: 1, status: 'in_progress' as const }, before: { status: 'todo' as const, sprintId: 3 }, want: { status: 'in_progress' } },
    { name: 'an explicit sprint wins', move: { id: 1, status: 'todo' as const, sprintId: 4 }, before: { status: 'done' as const, sprintId: 3 }, want: { status: 'todo', sprintId: 4 } },
    { name: 'staying done keeps the sprint', move: { id: 1, status: 'done' as const }, before: { status: 'done' as const, sprintId: 3 }, want: { status: 'done' } },
  ])('$name', ({ move, before, want }) => {
    expect(movePatch(move, before, completed)).toEqual(want)
  })
})

describe('isCompletedSprint', () => {
  it('reads sprint states from cached sprint lists', () => {
    const lists = [[{ id: 3, state: 'completed' }, { id: 4, state: 'active' }] as Sprint[], undefined]
    const completed = isCompletedSprint(lists)
    expect(completed(3)).toBe(true)
    expect(completed(4)).toBe(false)
    expect(completed(99)).toBe(false)
  })
})

describe('recountProjects', () => {
  const projects = [{ id: 1, openCount: 3 }, { id: 2, openCount: 1 }] as Project[]
  it('finishing a task lowers its project count only', () => {
    const out = recountProjects(projects, 1, 'todo', 'done')
    expect(out.map((p) => p.openCount)).toEqual([2, 1])
    expect(out[1]).toBe(projects[1])
  })
  it('reopening a task raises the count', () => {
    expect(recountProjects(projects, 2, 'done', 'in_progress')[1].openCount).toBe(2)
  })
  it('open-to-open changes keep the same list', () => {
    expect(recountProjects(projects, 1, 'todo', 'in_progress')).toBe(projects)
  })
})
