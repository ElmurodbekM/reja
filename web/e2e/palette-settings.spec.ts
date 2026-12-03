import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'
import { ru } from '../src/i18n/ru'
import { localToday } from '../src/lib/dates'
import type { Project, Sprint, Task } from '../src/api/types'
import { PASSWORD } from './global-setup'

test.use({ locale: 'en-US' })

const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' }

async function apiJSON<T>(req: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const res = await req.fetch(`/api/v1${path}`, { method, headers, data })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

// The e2e server is shared across spec files: this spec owns the project keys PAL, PAB, SET, SEA and PST.
async function seedProject(req: APIRequestContext, key: string, tasks: object[] = []): Promise<Project> {
  const project = await apiJSON<Project>(req, 'POST', '/projects', { key, name: `Palette ${key}`, color: '#16a34a', icon: 'leaf' })
  for (const t of tasks) await apiJSON<Task>(req, 'POST', `/projects/${project.id}/tasks`, t)
  return project
}

const sidebar = (page: Page) => page.getByRole('navigation', { name: en['nav.label'] })
const quickCreate = (page: Page) => page.getByRole('dialog', { name: en['task.new'] })
const palette = (page: Page) => page.getByRole('dialog', { name: en['palette.label'] })

test('C opens quick create; Enter adds the task to the backlog of the current project', async ({ page }) => {
  await seedProject(page.request, 'PAL', [{ title: 'Existing task' }])
  await page.goto('/p/PAL/backlog')
  await expect(page.locator('[data-task-row="PAL-1"]')).toBeVisible()

  await page.keyboard.press('c')
  const dialog = quickCreate(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel(en['quick.project'])).toHaveValue(/.+/)
  await expect(dialog.getByLabel(en['quick.project']).locator('option:checked')).toHaveText(/Palette PAL/)
  await expect(dialog.getByText(en['quick.intoBacklog'])).toBeVisible()
  await expect(dialog.getByLabel(en['quick.titleLabel'])).toBeFocused()
  await page.keyboard.type('Water the plants')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()

  const row = page.getByRole('region', { name: en['backlog.title'], exact: true }).locator('[data-task-row="PAL-2"]')
  await expect(row).toContainText('Water the plants')
  const task = await apiJSON<Task>(page.request, 'GET', '/tasks/PAL-2')
  expect(task.sprintId).toBeNull()
  expect(task.status).toBe('backlog')

  // Typing in a field never triggers the shortcut.
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette(page)).toBeVisible()
  await page.keyboard.type('c')
  await expect(quickCreate(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(palette(page)).toBeHidden()
})

test('quick create on a board with an active sprint adds into that sprint', async ({ page }) => {
  const project = await seedProject(page.request, 'PAB', [{ title: 'Seed' }])
  const sprint = await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})
  await apiJSON(page.request, 'POST', `/sprints/${sprint.id}/start`, { today: localToday() })

  await page.goto('/p/PAB/board')
  await expect(page.getByText(en['board.empty']).first()).toBeVisible()
  await page.keyboard.press('c')
  const dialog = quickCreate(page)
  await expect(dialog.getByText(en['quick.intoSprint'].replace('{name}', 'Sprint 1'))).toBeVisible()
  await page.keyboard.type('Sprint work')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-task-card="PAB-2"]')).toContainText('Sprint work')
  const task = await apiJSON<Task>(page.request, 'GET', '/tasks/PAB-2')
  expect(task.sprintId).toBe(sprint.id)
  expect(task.status).toBe('todo')
})

test('Cmd+K finds a task by title and Enter opens its panel; Esc returns focus', async ({ page }) => {
  await seedProject(page.request, 'SEA', [{ title: 'Renew the zebra license' }, { title: 'Something else' }])
  await page.goto('/')
  const trigger = sidebar(page).getByRole('button', { name: en['palette.search'] })
  await trigger.focus()

  await page.keyboard.press('ControlOrMeta+k')
  const dialog = palette(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('option', { name: new RegExp(en['task.new']) })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()

  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('zebra')
  const hit = dialog.getByRole('option', { name: /SEA-1.*Renew the zebra license/ })
  await expect(hit).toBeVisible()
  await expect(hit).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Task SEA-1' })).toBeVisible()
  await expect(page).toHaveURL(/task=SEA-1/)

  // Projects navigate.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Task SEA-1' })).toBeHidden()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(dialog).toBeVisible()
  await page.keyboard.type('Palette SEA')
  await expect(dialog.getByRole('option', { name: /Palette SEA/ })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/p\/SEA\/board/)
})

test('palette: Enter never opens a stale result; a failed search says so', async ({ page }) => {
  await seedProject(page.request, 'PST', [{ title: 'Quokka feeding schedule' }])
  await page.goto('/')
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = palette(page)
  await page.keyboard.type('quokka')
  await expect(dialog.getByRole('option', { name: /PST-1/ })).toHaveAttribute('aria-selected', 'true')

  // The next query's results are slow: the old hit stays visible but can't be picked.
  await page.route('**/api/v1/search?q=quokkaz*', async (route) => {
    await new Promise((r) => setTimeout(r, 1500))
    await route.continue()
  })
  await page.keyboard.type('z')
  await page.waitForTimeout(250)
  await expect(dialog.getByRole('option', { name: /PST-1/ })).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(page).not.toHaveURL(/task=/)
  await expect(dialog.getByText(en['palette.empty'])).toBeVisible()
  await expect(page).not.toHaveURL(/task=/)

  await page.route('**/api/v1/search?q=boom*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"x"}}' }))
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('boom')
  await expect(dialog.getByRole('alert')).toHaveText(en['palette.error'])
  await expect(dialog.getByText(en['palette.empty'])).toHaveCount(0)
})

test('quick create rejects a blank title', async ({ page }) => {
  await page.goto('/p/PST/backlog')
  await expect(page.locator('[data-task-row="PST-1"]')).toBeVisible()
  await page.keyboard.press('c')
  const dialog = quickCreate(page)
  await page.keyboard.type('   ')
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText(en['quick.titleRequired'])
  await expect(dialog).toBeVisible()
})

test('J/K move focus through task rows and Enter opens the focused one', async ({ page }) => {
  await page.goto('/p/SEA/tasks')
  await expect(page.locator('[data-task-row="SEA-2"]')).toBeVisible()
  await page.keyboard.press('j')
  await expect(page.locator('[data-task-row="SEA-1"] button[data-task-nav]')).toBeFocused()
  await page.keyboard.press('j')
  await expect(page.locator('[data-task-row="SEA-2"] button[data-task-nav]')).toBeFocused()
  await page.keyboard.press('k')
  await expect(page.locator('[data-task-row="SEA-1"] button[data-task-nav]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Task SEA-1' })).toBeVisible()
})

test('settings: language, labels, archived projects', async ({ page }) => {
  const project = await seedProject(page.request, 'SET')
  await apiJSON(page.request, 'PATCH', `/projects/${project.id}`, { archived: true })

  await page.goto('/settings')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: en['nav.settings'], level: 1 })).toBeVisible()

  // Archived projects can be restored.
  const archived = main.getByRole('region', { name: en['settings.archived'] })
  await archived.getByRole('button', { name: en['settings.unarchiveNamed'].replace('{name}', 'Palette SET') }).click()
  await expect(sidebar(page).getByRole('link', { name: /Palette SET/ })).toBeVisible()
  await expect(archived.getByText('Palette SET')).toHaveCount(0)

  // Labels: create, rename.
  const labels = main.getByRole('region', { name: en['settings.labels'] })
  await labels.getByLabel(en['settings.labelName']).fill('Errand')
  await labels.getByRole('button', { name: en['settings.addLabel'] }).click()
  const name = labels.getByRole('textbox', { name: en['settings.renameLabel'].replace('{name}', 'Errand') })
  await expect(name).toHaveValue('Errand')
  await name.fill('Errands')
  await name.press('Enter')
  await expect.poll(async () => (await apiJSON<{ name: string }[]>(page.request, 'GET', '/labels')).map((l) => l.name)).toContain('Errands')

  // Language switch applies at once.
  await main.getByRole('radio', { name: 'Русский' }).click()
  await expect(page.getByRole('navigation', { name: ru['nav.label'] }).getByRole('link', { name: ru['today.title'] })).toBeVisible()
  await expect(page.getByRole('main').getByRole('heading', { name: ru['nav.settings'], level: 1 })).toBeVisible()
})

test('export downloads a version 1 file; importing it back keeps the data', async ({ page }, testInfo) => {
  await page.goto('/settings')
  const data = page.getByRole('main').getByRole('region', { name: en['settings.data'] })

  const [download] = await Promise.all([page.waitForEvent('download'), data.getByRole('button', { name: en['settings.export'], exact: true }).click()])
  expect(download.suggestedFilename()).toBe(`reja-export-${localToday()}.json`)
  const buffer = readFileSync(await download.path())
  const doc = JSON.parse(buffer.toString('utf8'))
  expect(doc.version).toBe(1)
  expect(doc.projects.some((p: Project) => p.key === 'PAL')).toBe(true)

  await data.getByLabel(en['settings.importFile']).setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer })
  const confirm = page.getByRole('dialog', { name: en['settings.importTitle'] })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText(download.suggestedFilename())
  await confirm.getByRole('button', { name: en['settings.importButton'] }).click()
  await expect(confirm).toBeHidden()
  await expect(page.getByText(en['settings.imported'])).toBeVisible()
  await expect(sidebar(page).getByRole('link', { name: /Palette PAL/ })).toBeVisible()
  expect((await apiJSON<Task>(page.request, 'GET', '/tasks/PAL-2')).title).toBe('Water the plants')

  // A file over the server's 50 MB limit is refused before it is read.
  const huge = testInfo.outputPath('huge.json')
  writeFileSync(huge, Buffer.alloc(50 * 1024 * 1024 + 1, 32))
  await data.getByLabel(en['settings.importFile']).setInputFiles(huge)
  await expect(page.getByText(en['settings.importTooLarge'])).toBeVisible()
  await expect(page.getByRole('dialog', { name: en['settings.importTitle'] })).toHaveCount(0)

  // A bad file is rejected with the server's message and changes nothing.
  await data.getByLabel(en['settings.importFile']).setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":1}') })
  const retry = page.getByRole('dialog', { name: en['settings.importTitle'] })
  await retry.getByRole('button', { name: en['settings.importButton'] }).click()
  await expect(retry.getByRole('alert')).toContainText('arrays are all required')
})

test('log out from settings returns to the login screen', async ({ browser }) => {
  // A separate session, so the shared one used by the other specs stays valid.
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'en-US' })
  const page = await ctx.newPage()
  await page.goto('/login')
  await page.getByLabel(en['auth.password']).fill(PASSWORD)
  await page.getByRole('button', { name: en['auth.loginButton'] }).click()
  await expect(sidebar(page)).toBeVisible()

  await page.goto('/settings')
  await page.getByRole('main').getByRole('button', { name: en['settings.logout'] }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('button', { name: en['auth.loginButton'] })).toBeVisible()
  const res = await page.request.get('/api/v1/auth/state')
  expect((await res.json()).authenticated).toBe(false)
  await ctx.close()
})
