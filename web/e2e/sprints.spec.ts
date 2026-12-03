import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'
import { addDays, localToday } from '../src/lib/dates'
import type { Project, Sprint, Task } from '../src/api/types'

test.use({ locale: 'en-US' })

const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' }

async function apiJSON<T>(req: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const res = await req.fetch(`/api/v1${path}`, { method, headers, data })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

// The e2e server is shared across spec files: this spec owns the project keys SPR, SPB, SPK, SPD and SPF.
async function seedProject(req: APIRequestContext, key: string, tasks: object[]): Promise<Project> {
  const project = await apiJSON<Project>(req, 'POST', '/projects', { key, name: `Sprints ${key}`, color: '#2563eb', icon: 'rocket' })
  for (const t of tasks) await apiJSON<Task>(req, 'POST', `/projects/${project.id}/tasks`, t)
  return project
}

/** Project tab link (scoped: other specs' projects in the sidebar may share the name). */
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: en['project.views'] }).getByRole('link', { name, exact: true })
const block = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const rowKeys = (scope: Locator) => scope.locator('[data-task-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-task-row')))
const task = (req: APIRequestContext, key: string) => apiJSON<Task>(req, 'GET', `/tasks/${key}`)

/**
 * Drags with real mouse moves (dnd-kit needs a few intermediate events to activate and track).
 * dnd-kit swallows clicks for 50ms after a drop, so it waits that out before the next action.
 */
async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 4 })
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 60), { steps: 12 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(100)
}

/** Presses a key at human speed: dnd-kit's keyboard sensor starts listening for arrows a tick after the lift. */
async function press(page: Page, key: string) {
  await page.keyboard.press(key)
  await page.waitForTimeout(80)
}

test('sprint lifecycle: plan, start, progress, complete with carry-over', async ({ page }) => {
  await seedProject(page.request, 'SPR', [{ title: 'Plan the trip' }, { title: 'Book flights' }, { title: 'Pack bags' }])

  // No sprints yet: a plain task list with a subtle "Create sprint" action.
  await page.goto('/p/SPR/backlog')
  const backlog = block(page, en['backlog.title'])
  await expect.poll(() => rowKeys(backlog)).toEqual(['SPR-1', 'SPR-2', 'SPR-3'])
  await expect(page.locator('[data-sprint-block]')).toHaveCount(0)

  await page.getByRole('button', { name: en['sprint.create'] }).click()
  const sprint1 = block(page, 'Sprint 1')
  await expect(sprint1).toBeVisible()
  await expect(sprint1.getByText(en['sprint.dropHere'])).toBeVisible()

  // Drag two backlog tasks into the sprint: the server turns them into "todo".
  await drag(page, backlog.locator('[data-task-row="SPR-1"]'), sprint1)
  await expect.poll(() => rowKeys(sprint1)).toEqual(['SPR-1'])
  await drag(page, backlog.locator('[data-task-row="SPR-2"]'), sprint1.locator('[data-task-row="SPR-1"]'))
  await expect.poll(async () => (await rowKeys(sprint1)).sort()).toEqual(['SPR-1', 'SPR-2'])
  await expect.poll(() => rowKeys(backlog)).toEqual(['SPR-3'])
  await expect.poll(async () => (await task(page.request, 'SPR-2')).status).toBe('todo')
  expect((await task(page.request, 'SPR-1')).sprintId).not.toBeNull()

  // Start: the dialog suggests today … today + 13 (project default 14 days).
  await sprint1.getByRole('button', { name: en['sprint.start'] }).click()
  const dialog = page.getByRole('dialog')
  const today = localToday()
  await expect(dialog.getByLabel(en['sprint.startDate'])).toHaveValue(today)
  await expect(dialog.getByLabel(en['sprint.endDate'])).toHaveValue(addDays(today, 13))
  await dialog.getByLabel(en['sprint.goal']).fill('Ready for the trip')
  await dialog.getByRole('button', { name: en['sprint.startButton'] }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sprint1.getByText(en['sprint.active'])).toBeVisible()
  await expect(sprint1.getByText('Ready for the trip')).toBeVisible()

  // The board shows the sprint header with its progress.
  await tab(page, en['project.tabBoard']).click()
  const header = page.locator('[data-sprint-header]')
  await expect(header).toContainText('Sprint 1')
  await expect(header).toContainText('0 / 2')

  // Mark one done (drag to Done) → 1 / 2.
  const done = page.getByRole('region', { name: en['status.done'], exact: true })
  await drag(page, page.locator('[data-task-card="SPR-1"]'), done)
  await expect(done.locator('[data-task-card="SPR-1"]')).toBeVisible()
  await expect(header).toContainText('1 / 2')

  // Complete, carrying the open task to the next sprint (the default choice).
  await header.getByRole('button', { name: en['sprint.complete'] }).click()
  const complete = page.getByRole('dialog')
  await expect(complete).toContainText(en['sprint.progress'].replace('{done}', '1').replace('{total}', '2'))
  await expect(complete.getByRole('radio', { name: en['sprint.carryNext'] })).toBeChecked()
  await complete.getByRole('button', { name: en['sprint.completeButton'] }).click()
  await expect(complete).toHaveCount(0)

  // Board falls back to the no-sprint mode; the backlog shows Sprint 2 with the open task.
  await expect(page.locator('[data-sprint-header]')).toHaveCount(0)
  await expect(page.getByRole('region', { name: en['status.backlog'], exact: true })).toBeVisible()
  await tab(page, en['project.tabBacklog']).click()
  const sprint2 = block(page, 'Sprint 2')
  await expect.poll(() => rowKeys(sprint2)).toEqual(['SPR-2'])
  await expect(block(page, 'Sprint 1')).toHaveCount(0)
  await expect.poll(() => rowKeys(block(page, en['backlog.title']))).toEqual(['SPR-3'])
})

test('planned sprints: another active sprint blocks start; edit and delete a planned sprint', async ({ page }) => {
  const project = await seedProject(page.request, 'SPB', [{ title: 'Alpha' }, { title: 'Beta' }])
  const s1 = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})
  const s2 = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})
  await apiJSON<Sprint>(page.request, 'POST', `/sprints/${s1.id}/start`, { today: localToday() })
  const tasks = await apiJSON<Task[]>(page.request, 'GET', `/projects/${project.id}/tasks`)
  await apiJSON<Task>(page.request, 'POST', `/tasks/${tasks[1].id}/move`, { sprintId: s2.id })

  await page.goto('/p/SPB/backlog')
  // Active first, then planned, then the backlog.
  await expect(page.locator('[data-sprint-block]')).toHaveText([/Sprint 1/, /Sprint 2/])
  const sprint2 = block(page, 'Sprint 2')

  // Starting while another sprint is active shows a clear message.
  await sprint2.getByRole('button', { name: en['sprint.start'] }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: en['sprint.startButton'] }).click()
  await expect(dialog.getByRole('alert')).toHaveText(en['sprint.anotherActive'])
  await dialog.getByRole('button', { name: en['common.cancel'] }).click()

  // Rename the planned sprint.
  await sprint2.getByRole('button', { name: en['sprint.editNamed'].replace('{name}', 'Sprint 2') }).click()
  const edit = page.getByRole('dialog')
  await edit.getByLabel(en['sprint.name']).fill('Polish')
  await edit.getByRole('button', { name: en['common.save'] }).click()
  const polish = block(page, 'Polish')
  await expect(polish).toBeVisible()
  await expect.poll(async () => (await apiJSON<Sprint[]>(page.request, 'GET', `/projects/${project.id}/sprints`)).find((s) => s.id === s2.id)?.name).toBe('Polish')

  // Delete it: confirm first; its task returns to the backlog.
  await polish.getByRole('button', { name: en['sprint.deleteNamed'].replace('{name}', 'Polish') }).click()
  await polish.getByRole('button', { name: en['sprint.deleteConfirmButton'], exact: true }).click()
  await expect(block(page, 'Polish')).toHaveCount(0)
  await expect.poll(() => rowKeys(block(page, en['backlog.title']))).toEqual(['SPB-1', 'SPB-2'])
})

test('backlog: keyboard moves a task into a sprint and the request carries the sprint', async ({ page }) => {
  const project = await seedProject(page.request, 'SPK', [{ title: 'One' }, { title: 'Two' }])
  const sprint = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, { name: 'Focus' })
  const bodies: unknown[] = []
  page.on('request', (r) => r.url().endsWith('/move') && bodies.push(r.postDataJSON()))

  await page.goto('/p/SPK/backlog')
  const backlog = block(page, en['backlog.title'])
  await expect.poll(() => rowKeys(backlog)).toEqual(['SPK-1', 'SPK-2'])

  // Space lifts, ArrowUp carries it into the (empty) sprint above, Space drops.
  await backlog.locator('[data-row-handle="SPK-1"]').focus()
  for (const k of ['Space', 'ArrowUp', 'Space']) await press(page, k)
  await expect.poll(() => rowKeys(block(page, 'Focus'))).toEqual(['SPK-1'])
  await expect.poll(() => bodies.length).toBe(1)
  expect(bodies[0]).toEqual({ sprintId: sprint.id })
  await expect.poll(async () => (await task(page.request, 'SPK-1')).sprintId).toBe(sprint.id)

  // Enter on a focused row opens the task panel.
  await backlog.locator('[data-row-handle="SPK-2"]').focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\?task=SPK-2$/)
})

test('completing an all-done sprint creates no new sprint', async ({ page }) => {
  const project = await seedProject(page.request, 'SPD', [])
  const sprint = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})
  await apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, { title: 'Only task', sprintId: sprint.id, status: 'done' })
  await apiJSON<Sprint>(page.request, 'POST', `/sprints/${sprint.id}/start`, { today: localToday() })
  const bodies: unknown[] = []
  page.on('request', (r) => r.url().endsWith('/complete') && bodies.push(r.postDataJSON()))

  await page.goto('/p/SPD/board')
  await page.locator('[data-sprint-header]').getByRole('button', { name: en['sprint.complete'] }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(en['sprint.allDone'])
  await expect(dialog.getByRole('radio')).toHaveCount(0)
  await dialog.getByRole('button', { name: en['sprint.completeButton'] }).click()
  await expect(dialog).toHaveCount(0)
  expect(bodies[0]).toMatchObject({ carryOver: 'backlog' })
  const sprints = await apiJSON<Sprint[]>(page.request, 'GET', `/projects/${project.id}/sprints`)
  expect(sprints.map((s) => s.state)).toEqual(['completed'])
})

test('start dialog: focus starts on the dates and lands on the sprint after starting; a stale sprint gets a generic conflict', async ({ page }) => {
  const project = await seedProject(page.request, 'SPF', [{ title: 'Task' }])
  const s1 = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})
  const s2 = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})

  await page.goto('/p/SPF/backlog')
  await block(page, 'Sprint 1').getByRole('button', { name: en['sprint.start'] }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel(en['sprint.startDate'])).toBeFocused()
  await dialog.getByRole('button', { name: en['sprint.startButton'] }).click()
  await expect(dialog).toHaveCount(0)
  await expect(block(page, 'Sprint 1').getByRole('heading', { name: 'Sprint 1' })).toBeFocused()

  // Behind the page's back: Sprint 1 completes and Sprint 2 starts, so Sprint 2 is no longer
  // planned while no *other* sprint is active — the 409 is not the "another active" case.
  await apiJSON(page.request, 'POST', `/sprints/${s1.id}/complete`, { today: localToday(), carryOver: 'backlog' })
  await block(page, 'Sprint 2').getByRole('button', { name: en['sprint.start'] }).click()
  await apiJSON<Sprint>(page.request, 'POST', `/sprints/${s2.id}/start`, { today: localToday() })
  await page.getByRole('dialog').getByRole('button', { name: en['sprint.startButton'] }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(en['sprint.conflict'])
})
