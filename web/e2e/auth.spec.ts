import { expect, test } from '@playwright/test'
import { en } from '../src/i18n/en'
import { PASSWORD } from './global-setup'

// Auth flows run logged out.
test.use({ storageState: { cookies: [], origins: [] }, locale: 'en-US' })

test('wrong password shows an error', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel(en['auth.password']).fill('definitely-wrong')
  await page.getByRole('button', { name: en['auth.loginButton'] }).click()
  await expect(page.getByText(en['auth.wrongPassword'])).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})

test('correct password lands on Today', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel(en['auth.password']).fill(PASSWORD)
  await page.getByRole('button', { name: en['auth.loginButton'] }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: en['today.title'] })).toBeVisible()
})
