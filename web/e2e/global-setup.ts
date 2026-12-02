import { request } from '@playwright/test'

export const PASSWORD = 'password123'

// Completes first-run setup against the fresh e2e server and saves the session.
export default async function globalSetup() {
  const ctx = await request.newContext({
    baseURL: 'http://localhost:8099',
    extraHTTPHeaders: { 'Content-Type': 'application/json', 'X-Requested-With': 'reja' },
  })
  const res = await ctx.post('/api/v1/auth/setup', { data: { password: PASSWORD } })
  if (res.status() !== 204) throw new Error(`setup failed: ${res.status()} ${await res.text()}`)
  await ctx.storageState({ path: 'e2e/.auth/state.json' })
  await ctx.dispose()
}
