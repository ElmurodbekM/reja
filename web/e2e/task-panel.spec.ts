import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'
import type { Project, Task, TaskDetail } from '../src/api/types'

test.use({ locale: 'en-US' })

const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' }

async function apiJSON<T>(req: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const res = await req.fetch(`/api/v1${path}`, { method, headers, data })
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

// The e2e server is shared across spec files: this spec owns project key TPN.
async function newTask(req: APIRequestContext, body: object): Promise<Task> {
  let project = (await apiJSON<Project[]>(req, 'GET', '/projects')).find((p) => p.key === 'TPN')
  project ??= await apiJSON<Project>(req, 'POST', '/projects', { key: 'TPN', name: 'Task panel', color: '#2563eb' })
  return apiJSON<Task>(req, 'POST', `/projects/${project.id}/tasks`, body)
}

const panelFor = (page: Page, key: string) => page.getByRole('dialog', { name: `Task ${key}` })

test('opens from ?task=, renames and the title persists', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Write the panel' })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  const title = panel.getByRole('textbox', { name: en['panel.title'] })
  await expect(title).toHaveValue('Write the panel')

  await title.fill('Write the task panel')
  await title.press('Enter')
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).title).toBe('Write the task panel')
  await page.reload()
  await expect(panelFor(page, task.key).getByRole('textbox', { name: en['panel.title'] })).toHaveValue('Write the task panel')
})

test('S opens the status menu and the choice is saved', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Status by keyboard' })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  await expect(panel).toBeFocused()

  await page.keyboard.press('s')
  await panel.getByRole('option', { name: en['status.in_progress'] }).click()
  await expect(panel.getByRole('button', { name: new RegExp(en['panel.status']) })).toContainText(en['status.in_progress'])
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).status).toBe('in_progress')
})

test('subtasks: add two, toggle one, state persists', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Has subtasks' })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  const add = panel.getByRole('textbox', { name: en['subtasks.add'] })
  await add.fill('First step')
  await add.press('Enter')
  await expect(panel.getByRole('checkbox', { name: 'First step' })).toBeVisible()
  await add.fill('Second step')
  await add.press('Enter')
  await panel.getByRole('checkbox', { name: 'Second step' }).click()
  await expect(panel.getByRole('checkbox', { name: 'Second step' })).toBeChecked()
  await expect.poll(async () => (await apiJSON<TaskDetail>(page.request, 'GET', `/tasks/${task.key}`)).subtasks.map((s) => s.done)).toEqual([false, true])

  await page.reload()
  const reloaded = panelFor(page, task.key)
  await expect(reloaded.getByRole('checkbox', { name: 'First step' })).not.toBeChecked()
  await expect(reloaded.getByRole('checkbox', { name: 'Second step' })).toBeChecked()
})

test('description renders raw html as text', async ({ page }) => {
  const payload = '<img src=x onerror="window.__xss=1">'
  const task = await newTask(page.request, { title: 'XSS check' })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  await panel.getByRole('button', { name: en['panel.editDescription'] }).click()
  const editor = panel.getByRole('textbox', { name: en['panel.description'] })
  await editor.fill(`${payload}\n\nSome **bold** text`)
  await editor.blur()

  await expect(panel.getByText(payload, { exact: true })).toBeVisible()
  await expect(panel.locator('strong', { hasText: 'bold' })).toBeVisible()
  await expect(panel.locator('img')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined()
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).description).toContain(payload)
})

test('Esc closes the panel, removes ?task and returns focus', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Close me', status: 'in_progress' })
  await page.goto('/')
  const rowButton = page.locator(`[data-task-row="${task.key}"]`).getByRole('button', { name: new RegExp(task.key) })
  await rowButton.click()
  await expect(page).toHaveURL(new RegExp(`task=${task.key}`))
  const panel = panelFor(page, task.key)
  await expect(panel).toBeFocused()

  // Esc while typing in the title only leaves the field.
  const title = panel.getByRole('textbox', { name: en['panel.title'] })
  await title.click()
  await page.keyboard.press('Escape')
  await expect(panel).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(page).not.toHaveURL(/task=/)
  await expect(rowButton).toBeFocused()
})

test('delete asks for confirmation, then closes the panel', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Delete me' })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  await panel.getByRole('button', { name: en['panel.delete'], exact: true }).click()
  await expect(panel.getByText('Delete TPN')).toBeVisible()
  await panel.getByRole('button', { name: en['panel.deleteConfirmButton'], exact: true }).click()
  await expect(panel).toBeHidden()
  await expect(page).not.toHaveURL(/task=/)
  await expect.poll(async () => (await page.request.get(`/api/v1/tasks/${task.key}`)).status()).toBe(404)
})
