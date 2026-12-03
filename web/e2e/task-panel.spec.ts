import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'
import type { Project, Sprint, Task, TaskDetail } from '../src/api/types'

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

test('a label created from the picker is attached and persists', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Needs a label' })
  const name = `tpn-${Date.now()}`
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  await expect(panel).toBeFocused()
  await page.keyboard.press('l')
  await page.keyboard.type(name)
  await panel.getByRole('option', { name: en['labels.create'].replace('{name}', name) }).click()
  await expect(panel.getByRole('button', { name: en['labels.remove'].replace('{name}', name) })).toBeVisible()
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).labelIds).toHaveLength(1)

  await page.reload()
  await expect(panelFor(page, task.key).getByRole('button', { name: en['labels.remove'].replace('{name}', name) })).toBeVisible()
})

test('status by keyboard only; Esc in the menu closes just the menu', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Keyboard status' })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  await expect(panel).toBeFocused()

  await page.keyboard.press('s')
  await expect(panel.getByRole('option', { name: en['status.backlog'] })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  const trigger = panel.getByRole('button', { name: new RegExp(en['panel.status']) })
  await expect(trigger).toContainText(en['status.todo'])
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).status).toBe('todo')

  await page.keyboard.press('s')
  await expect(panel.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel.getByRole('listbox')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`task=${task.key}`))
})

test('subtask reorder with arrow keys on the handle persists', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Reorder subtasks' })
  for (const title of ['Alpha', 'Beta', 'Gamma']) await apiJSON(page.request, 'POST', `/tasks/${task.id}/subtasks`, { title })
  await page.goto(`/?task=${task.key}`)
  const panel = panelFor(page, task.key)
  const order = () => panel.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
  await expect.poll(order).toEqual(['Alpha', 'Beta', 'Gamma'])

  await panel.getByRole('button', { name: en['subtasks.reorder'].replace('{title}', 'Gamma') }).focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect.poll(order).toEqual(['Gamma', 'Alpha', 'Beta'])
  await expect(panel.getByRole('button', { name: en['subtasks.reorder'].replace('{title}', 'Gamma') })).toBeFocused()
  await expect
    .poll(async () => (await apiJSON<TaskDetail>(page.request, 'GET', `/tasks/${task.key}`)).subtasks.map((s) => s.title))
    .toEqual(['Gamma', 'Alpha', 'Beta'])

  await page.reload()
  await expect.poll(order).toEqual(['Gamma', 'Alpha', 'Beta'])
})

test('a failed subtask toggle rolls back and shows an error', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Toggle fails' })
  await apiJSON(page.request, 'POST', `/tasks/${task.id}/subtasks`, { title: 'Stubborn' })
  await page.route('**/api/v1/subtasks/*', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"boom"}}' })
      : route.fallback(),
  )
  await page.goto(`/?task=${task.key}`)
  const box = panelFor(page, task.key).getByRole('checkbox', { name: 'Stubborn' })
  await box.click()
  await expect(page.getByText(en['app.error'])).toBeVisible()
  await expect(box).not.toBeChecked()
  expect((await apiJSON<TaskDetail>(page.request, 'GET', `/tasks/${task.key}`)).subtasks[0].done).toBe(false)
})

test('an unsaved description edit survives browser Back', async ({ page }) => {
  const task = await newTask(page.request, { title: 'Back saves', status: 'in_progress' })
  await page.goto('/')
  await page.locator(`[data-task-row="${task.key}"]`).getByRole('button', { name: new RegExp(task.key) }).click()
  const panel = panelFor(page, task.key)
  await expect(panel).toBeFocused()
  await panel.getByRole('button', { name: en['panel.editDescription'] }).click()
  await panel.getByRole('textbox', { name: en['panel.description'] }).fill('Typed, then went back')

  await page.goBack()
  await expect(page).not.toHaveURL(/task=/)
  await expect(panel).toBeHidden()
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).description).toBe('Typed, then went back')
})

test('an unsaved title edit survives switching to another task', async ({ page }) => {
  const a = await newTask(page.request, { title: 'Switch from' })
  const b = await newTask(page.request, { title: 'Switch to' })
  await page.goto(`/?task=${a.key}`)
  const title = panelFor(page, a.key).getByRole('textbox', { name: en['panel.title'] })
  await title.fill('Edited before switching')
  // Change ?task without blurring the field first (as a history navigation would).
  await page.evaluate((key) => {
    history.pushState(null, '', `/?task=${key}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }, b.key)
  await expect(panelFor(page, b.key).getByRole('textbox', { name: en['panel.title'] })).toHaveValue('Switch to')
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${a.key}`)).title).toBe('Edited before switching')
})

// This test owns project key FIX.
test('sprint can be set from the panel and the task shows in that sprint', async ({ page }) => {
  const project = await apiJSON<Project>(page.request, 'POST', '/projects', { key: 'FIX', name: 'Panel sprint', color: '#16a34a' })
  await apiJSON<Sprint>(page.request, 'POST', `/projects/${project.id}/sprints`, {})
  const task = await apiJSON<Task>(page.request, 'POST', `/projects/${project.id}/tasks`, { title: 'Plan me' })
  expect(task.sprintId).toBeNull()

  await page.goto(`/p/FIX/backlog?task=${task.key}`)
  const panel = panelFor(page, task.key)
  const sprintButton = panel.getByRole('button', { name: new RegExp(`^${en['panel.sprint']}:`) })
  await expect(sprintButton).toContainText(en['panel.sprintBacklog'])
  await sprintButton.click()
  await panel.getByRole('option', { name: 'Sprint 1' }).click()
  await expect(sprintButton).toContainText('Sprint 1')
  // The server's rule (backlog status + sprint = todo) shows at once in the status field.
  await expect(panel.getByRole('button', { name: new RegExp(`^${en['panel.status']}:`) })).toContainText(en['status.todo'])
  await expect.poll(async () => (await apiJSON<Task>(page.request, 'GET', `/tasks/${task.key}`)).status).toBe('todo')

  await panel.getByRole('button', { name: en['common.close'] }).click()
  const sprint1 = page.getByRole('region', { name: 'Sprint 1', exact: true })
  await expect(sprint1.locator(`[data-task-row="${task.key}"]`)).toBeVisible()
  await expect(page.getByRole('region', { name: en['backlog.title'], exact: true }).locator(`[data-task-row="${task.key}"]`)).toHaveCount(0)
})
