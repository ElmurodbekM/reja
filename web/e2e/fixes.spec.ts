import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'
import type { Project, Task } from '../src/api/types'
import { PASSWORD } from './global-setup'

test.use({ locale: 'en-US' })

const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' }

async function apiJSON<T>(req: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const res = await req.fetch(`/api/v1${path}`, { method, headers, data })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

// The e2e server is shared across spec files: this spec owns project key FXS.
async function fxs(req: APIRequestContext): Promise<Project> {
  const found = (await apiJSON<Project[]>(req, 'GET', '/projects')).find((p) => p.key === 'FXS')
  return found ?? apiJSON<Project>(req, 'POST', '/projects', { key: 'FXS', name: 'Fixes', color: '#db2777' })
}

const sidebar = (page: Page) => page.getByRole('navigation', { name: en['nav.label'] })
const region = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true })

test('the detected language is not saved until the user picks one', async ({ page }) => {
  await page.goto('/')
  await expect(sidebar(page)).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('reja.lang'))).toBeNull()

  await page.goto('/settings')
  await page.getByRole('main').getByRole('radio', { name: 'English' }).click()
  expect(await page.evaluate(() => localStorage.getItem('reja.lang'))).toBe('en')
})

test('a 401 from logout still signs out', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'en-US' })
  const page = await ctx.newPage()
  await page.goto('/login')
  await page.getByLabel(en['auth.password']).fill(PASSWORD)
  await page.getByRole('button', { name: en['auth.loginButton'] }).click()
  await expect(sidebar(page)).toBeVisible()

  // As if the session had expired in the meantime.
  await page.route('**/api/v1/auth/logout', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"code":"unauthorized","message":"sign in required"}}' }),
  )
  await page.goto('/settings')
  await page.getByRole('main').getByRole('button', { name: en['settings.logout'] }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText(en['app.error'])).toHaveCount(0)
  await ctx.close()
})

test('a drag that starts inside a dialog and ends on the backdrop keeps it open', async ({ page }) => {
  await page.goto('/')
  await sidebar(page).getByRole('button', { name: en['project.new'] }).click()
  const dialog = page.getByRole('dialog', { name: en['project.new'] })
  const name = dialog.getByLabel(en['project.name'])
  await name.fill('Selecting some text')
  const box = (await name.boundingBox())!
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(6, 6, { steps: 6 })
  await page.mouse.up()
  await expect(dialog).toBeVisible()

  // A real backdrop click still closes it.
  await page.mouse.click(6, 6)
  await expect(dialog).toBeHidden()
})

test('Today follows the date when a tab comes back after midnight', async ({ page }) => {
  const project = await fxs(page.request)
  const task = await apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, { title: 'Due on the second', dueDate: '2031-01-02' })
  await page.clock.install({ time: new Date(2031, 0, 1, 23, 50) })
  await page.goto('/')
  const row = page.getByRole('main').locator(`[data-task-row="${task.key}"]`)
  await expect(page.getByRole('main').getByRole('heading', { name: en['today.title'], level: 1 })).toBeVisible()
  await expect(row).toHaveCount(0)

  await page.clock.setSystemTime(new Date(2031, 0, 2, 8, 0))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(region(page, en['today.dueToday']).locator(`[data-task-row="${task.key}"]`)).toBeVisible()
  await apiJSON(page.request, 'PATCH', `/tasks/${task.id}`, { status: 'done' })
})

test('sidebar open count follows task changes; archiving updates Today at once', async ({ page }) => {
  const project = await fxs(page.request)
  const task = await apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, { title: 'Archive with project', status: 'in_progress' })
  // A second open task keeps the count above zero (a zero count is not shown).
  await apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, { title: 'Keeps the count visible' })
  const start = (await apiJSON<Project[]>(page.request, 'GET', '/projects')).find((p) => p.key === 'FXS')!.openCount
  await page.goto('/')
  const link = sidebar(page).getByRole('link', { name: /Fixes/ })
  await expect(link).toContainText(String(start))
  const row = region(page, en['today.inProgress']).locator(`[data-task-row="${task.key}"]`)
  await expect(row).toBeVisible()

  // Finishing a task lowers the count; reopening raises it again.
  await row.getByRole('button', { name: en['task.markDone'] }).click()
  await expect(link).toContainText(String(start - 1))
  await apiJSON(page.request, 'PATCH', `/tasks/${task.id}`, { status: 'in_progress' })
  await page.reload()
  await expect(link).toContainText(String(start))

  // Archive from the sidebar while Today is on screen: the task leaves Today without a reload.
  await expect(region(page, en['today.inProgress']).locator(`[data-task-row="${task.key}"]`)).toBeVisible()
  await link.hover()
  await sidebar(page).getByRole('button', { name: en['project.editNamed'].replace('{name}', 'Fixes') }).click()
  const todayRefetch = page.waitForRequest((r) => r.url().includes('/api/v1/today'))
  await page.getByRole('dialog', { name: en['project.edit'] }).getByRole('button', { name: en['project.archive'] }).click()
  await todayRefetch // archiving invalidates task-derived views, not just the project list
  await expect(page.getByRole('main').locator(`[data-task-row="${task.key}"]`)).toHaveCount(0)
})
