import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'
import type { BoardData, Project, Task } from '../src/api/types'

test.use({ locale: 'en-US' })

const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' }

async function apiJSON<T>(req: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const res = await req.fetch(`/api/v1${path}`, { method, headers, data })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

// The e2e server is shared across spec files: this spec owns the project keys BRD, BRR, BRB, BRX and BRF.
async function seedProject(req: APIRequestContext, key: string, name: string, tasks: object[]): Promise<Project> {
  const project = await apiJSON<Project>(req, 'POST', '/projects', { key, name, color: '#8b5cf6', icon: 'rocket' })
  for (const t of tasks) await apiJSON<Task>(req, 'POST', `/projects/${project.id}/tasks`, t)
  return project
}

const column = (page: Page, status: keyof typeof COLUMNS) => page.getByRole('region', { name: COLUMNS[status], exact: true })
const COLUMNS = {
  backlog: en['status.backlog'],
  todo: en['status.todo'],
  in_progress: en['status.in_progress'],
  done: en['status.done'],
}
const cardKeys = (col: Locator) => col.locator('[data-task-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-task-card')))

/** Drags with real mouse moves (dnd-kit needs a few intermediate events to activate and track). */
async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 4 })
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 60), { steps: 12 })
  await page.mouse.up()
}

/** Presses a key at human speed: dnd-kit's keyboard sensor starts listening for arrows a tick after the lift. */
async function press(page: Page, key: string) {
  await page.keyboard.press(key)
  await page.waitForTimeout(80)
}

test('board without a sprint: four columns, drag a card to another column', async ({ page }) => {
  await seedProject(page.request, 'BRD', 'Board', [{ title: 'Fix login', priority: 3 }, { title: 'Write docs', status: 'todo' }])

  await page.goto('/p/BRD/board')
  await expect(page.getByRole('heading', { name: 'Board', level: 1 })).toBeVisible()
  for (const status of ['backlog', 'todo', 'in_progress', 'done'] as const) await expect(column(page, status)).toBeVisible()
  await expect(page.locator('[data-sprint-header]')).toHaveCount(0)

  const card = column(page, 'backlog').locator('[data-task-card="BRD-1"]')
  await expect(card).toBeVisible()
  await drag(page, card, column(page, 'in_progress'))
  // Optimistic: the card is in its new column right away.
  await expect(column(page, 'in_progress').locator('[data-task-card="BRD-1"]')).toBeVisible()
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', '/tasks/BRD-1')).status).toBe('in_progress')

  await page.reload()
  await expect(column(page, 'in_progress').locator('[data-task-card="BRD-1"]')).toBeVisible()
  await expect(column(page, 'backlog').locator('[data-task-card="BRD-1"]')).toHaveCount(0)

  // A click (no drag) opens the task panel through the URL.
  await column(page, 'in_progress').getByText('Fix login').click()
  await expect(page).toHaveURL(/\?task=BRD-1$/)
})

test('board: keyboard reorder within a column persists after reload', async ({ page }) => {
  await seedProject(page.request, 'BRR', 'Reorder', [
    { title: 'First', status: 'todo' },
    { title: 'Second', status: 'todo' },
    { title: 'Third', status: 'todo' },
  ])
  await page.goto('/p/BRR/board')
  const todo = column(page, 'todo')
  await expect.poll(() => cardKeys(todo)).toEqual(['BRR-1', 'BRR-2', 'BRR-3'])

  // Space lifts, arrows move, space drops.
  await todo.locator('[data-task-card="BRR-3"]').focus()
  for (const k of ['Space', 'ArrowUp', 'ArrowUp', 'Space']) await press(page, k)
  await expect.poll(() => cardKeys(todo)).toEqual(['BRR-3', 'BRR-1', 'BRR-2'])

  await expect
    .poll(async () => {
      const p = (await apiJSON<Project[]>(page.request, 'GET', '/projects')).find((x) => x.key === 'BRR')!
      return (await apiJSON<BoardData>(page.request, 'GET', `/projects/${p.id}/board`)).tasks.map((t) => t.key)
    })
    .toEqual(['BRR-3', 'BRR-1', 'BRR-2'])
  await page.reload()
  await expect.poll(() => cardKeys(column(page, 'todo'))).toEqual(['BRR-3', 'BRR-1', 'BRR-2'])

  // Arrow right carries a card to the next column.
  await column(page, 'todo').locator('[data-task-card="BRR-2"]').focus()
  for (const k of ['Space', 'ArrowRight', 'Space']) await press(page, k)
  await expect(column(page, 'in_progress').locator('[data-task-card="BRR-2"]')).toBeVisible()
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', '/tasks/BRR-2')).status).toBe('in_progress')
})

test('board: a failed move rolls back and shows an error', async ({ page }) => {
  await seedProject(page.request, 'BRB', 'Rollback', [
    { title: 'Top', status: 'todo' },
    { title: 'Bottom', status: 'todo' },
  ])
  await page.route('**/api/v1/tasks/*/move', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"boom"}}' }),
  )
  await page.goto('/p/BRB/board')
  const todo = column(page, 'todo')
  await expect.poll(() => cardKeys(todo)).toEqual(['BRB-1', 'BRB-2'])
  await todo.locator('[data-task-card="BRB-1"]').focus()
  for (const k of ['Space', 'ArrowDown', 'Space']) await press(page, k)
  await expect(page.getByText(en['app.error'])).toBeVisible()
  await expect.poll(() => cardKeys(todo)).toEqual(['BRB-1', 'BRB-2'])
})

test('board: move requests carry the target neighbors (same column down, across between two cards)', async ({ page }) => {
  const project = await seedProject(page.request, 'BRX', 'Neighbors', [
    { title: 'A', status: 'todo' },
    { title: 'B', status: 'todo' },
    { title: 'C', status: 'todo' },
    { title: 'D', status: 'in_progress' },
    { title: 'E', status: 'in_progress' },
  ])
  const board = () => apiJSON<BoardData>(page.request, 'GET', `/projects/${project.id}/board`)
  const ids = Object.fromEntries((await board()).tasks.map((t) => [t.title, t.id]))
  const keysIn = async (status: Task['status']) => (await board()).tasks.filter((t) => t.status === status).map((t) => t.title)
  const bodies: unknown[] = []
  page.on('request', (r) => r.url().endsWith('/move') && bodies.push(r.postDataJSON()))

  await page.goto('/p/BRX/board')
  const todo = column(page, 'todo')
  const inProgress = column(page, 'in_progress')
  await expect.poll(() => cardKeys(todo)).toEqual(['BRX-1', 'BRX-2', 'BRX-3'])

  // Same column, downward: A goes below C.
  await todo.locator('[data-task-card="BRX-1"]').focus()
  for (const k of ['Space', 'ArrowDown', 'ArrowDown', 'Space']) await press(page, k)
  await expect.poll(() => bodies.length).toBe(1)
  expect(bodies[0]).toEqual({ beforeId: ids.C })
  await expect.poll(() => keysIn('todo')).toEqual(['B', 'C', 'A'])

  // Across, dropped between D and E.
  const card = todo.locator('[data-task-card="BRX-3"]')
  const a = (await card.boundingBox())!
  const e = (await inProgress.locator('[data-task-card="BRX-5"]').boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 4 })
  await page.mouse.move(e.x + e.width / 2, e.y + 4, { steps: 12 })
  await page.waitForTimeout(250)
  await page.mouse.up()
  await expect.poll(() => bodies.length).toBe(2)
  expect(bodies[1]).toEqual({ status: 'in_progress', beforeId: ids.D, afterId: ids.E })
  await expect.poll(() => keysIn('in_progress')).toEqual(['D', 'C', 'E'])
  await page.reload()
  await expect.poll(() => cardKeys(column(page, 'in_progress'))).toEqual(['BRX-4', 'BRX-3', 'BRX-5'])
  await expect.poll(() => cardKeys(column(page, 'todo'))).toEqual(['BRX-2', 'BRX-1'])
})

test('All tasks: filter by priority lives in the URL', async ({ page }) => {
  await seedProject(page.request, 'BRF', 'Filters', [
    { title: 'Urgent-ish', priority: 3 },
    { title: 'Someday', priority: 1 },
    { title: 'Also high', priority: 3, status: 'todo' },
    { title: 'No priority' },
  ])
  await page.goto('/p/BRF/board')
  await page.getByRole('link', { name: en['project.tabTasks'] }).click()
  await expect(page).toHaveURL(/\/p\/BRF\/tasks$/)
  const main = page.getByRole('main')
  await expect(main.locator('[data-task-row]')).toHaveCount(4)

  await main.getByRole('button', { name: new RegExp(`^${en['filters.priority']}`) }).click()
  await page.getByRole('option', { name: en['priority.3'] }).click()
  await expect(page).toHaveURL(/priority=3/)
  await expect(main.locator('[data-task-row]')).toHaveCount(2)
  await expect(main.locator('[data-task-row]')).toHaveText([/Urgent-ish/, /Also high/])

  // The filtered view is linkable.
  await page.reload()
  await expect(main.locator('[data-task-row]')).toHaveCount(2)
})

test('unknown project key shows a friendly not-found state', async ({ page }) => {
  await page.goto('/p/NOPE/board')
  await expect(page.getByRole('heading', { name: en['project.notFoundTitle'] })).toBeVisible()
})
