import { expect, test, type APIRequestContext } from '@playwright/test'
import { en } from '../src/i18n/en'
import { addDays, localToday } from '../src/lib/dates'
import type { Project, Task } from '../src/api/types'

test.use({ locale: 'en-US' })

const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' }

async function apiJSON<T>(req: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const res = await req.fetch(`/api/v1${path}`, { method, headers, data })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

test('Today: empty state, create project, grouped tasks, complete from circle', async ({ page }) => {
  // The e2e server is shared across spec files; archive whatever earlier specs
  // left behind so this run starts from the "no projects" state.
  for (const p of await apiJSON<Project[]>(page.request, 'GET', '/projects')) {
    await apiJSON(page.request, 'PATCH', `/projects/${p.id}`, { archived: true })
  }

  await page.goto('/')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: en['today.title'], level: 1 })).toBeVisible()
  const cta = main.getByRole('button', { name: en['project.create'], exact: true })
  await expect(cta).toBeVisible()
  await expect(main.getByRole('button')).toHaveCount(1)

  // Create the project through the dialog; the key is suggested from the name.
  await cta.click()
  const dialog = page.getByRole('dialog', { name: en['project.new'] })
  await dialog.getByLabel(en['project.name']).fill('ELMIX')
  await expect(dialog.getByLabel(en['project.key'])).toHaveValue('ELM')
  await dialog.getByRole('button', { name: en['common.create'], exact: true }).click()
  await expect(dialog).toBeHidden()
  const sidebar = page.getByRole('navigation', { name: en['nav.label'] })
  await expect(sidebar.getByRole('link', { name: /ELMIX/ })).toBeVisible()

  // Seed tasks through the API: overdue, due today, in progress.
  const project = (await apiJSON<Project[]>(page.request, 'GET', '/projects')).find((p) => p.key === 'ELM')!
  const today = localToday()
  const create = (body: object) => apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, body)
  expect((await create({ title: 'Fix login', dueDate: addDays(today, -1), priority: 3 })).key).toBe('ELM-1')
  expect((await create({ title: 'Reply to client', dueDate: today })).key).toBe('ELM-2')
  expect((await create({ title: 'Read chapter 3', status: 'in_progress' })).key).toBe('ELM-3')

  await page.reload()
  const overdue = main.getByRole('region', { name: en['today.overdue'] })
  const dueToday = main.getByRole('region', { name: en['today.dueToday'] })
  const inProgress = main.getByRole('region', { name: en['today.inProgress'] })
  await expect(overdue.getByText('ELM-1', { exact: true })).toBeVisible()
  await expect(dueToday.getByText('ELM-2', { exact: true })).toBeVisible()
  await expect(inProgress.getByText('ELM-3', { exact: true })).toBeVisible()
  await expect(overdue.getByText('ELM-2', { exact: true })).toHaveCount(0)
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([en['today.overdue'], en['today.dueToday'], en['today.inProgress']])

  // Clicking a row opens the task via the URL.
  await inProgress.getByText('Read chapter 3').click()
  await expect(page).toHaveURL(/\?task=ELM-3$/)
  // The task panel is modal; close it before working with the list again.
  await expect(page.getByRole('dialog', { name: 'Task ELM-3' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/task=/)

  // Completing from the status circle removes the task (and its now-empty group).
  await dueToday.getByRole('button', { name: en['task.markDone'] }).click()
  await expect(main.getByText('ELM-2', { exact: true })).toHaveCount(0)
  await expect(dueToday).toHaveCount(0)
  const done = await apiJSON<Task>(page.request, 'GET', '/tasks/ELM-2')
  expect(done.status).toBe('done')
})

test('Today: a failed completion rolls back and shows an error', async ({ page }) => {
  const project = await apiJSON<Project>(page.request, 'POST', '/projects', { key: 'TDF', name: 'Today failure' })
  await apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, { title: 'Will not complete', dueDate: localToday() })

  await page.route('**/api/v1/tasks/*', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"boom"}}' })
      : route.fallback(),
  )
  await page.goto('/')
  const dueToday = page.getByRole('main').getByRole('region', { name: en['today.dueToday'] })
  const row = dueToday.locator('[data-task-row="TDF-1"]')
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: en['task.markDone'] }).click()

  await expect(page.getByText(en['app.error'])).toBeVisible()
  await expect(row).toBeVisible()
  await expect(row.getByRole('button', { name: en['task.markDone'] })).toBeVisible()
  expect((await apiJSON<Task>(page.request, 'GET', '/tasks/TDF-1')).status).toBe('backlog')
})
