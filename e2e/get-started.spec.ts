import { test, expect } from '@playwright/test'

// #35: /get-started intent chooser, deep-links, registration, and redirects

test.describe('get-started & registration', () => {
  test('shows 3-card intent chooser at /get-started', async ({ page }) => {
    await page.goto('/get-started')
    await expect(page.getByText('Come to a meeting')).toBeVisible()
    await expect(page.getByText("I've joined the club")).toBeVisible()
    await expect(page.getByText('Ask a question')).toBeVisible()
  })

  test('?intent=attend skips chooser and shows simplified RSVP form', async ({ page }) => {
    await page.goto('/get-started?intent=attend')
    await expect(page.getByRole('heading', { name: /reserve your spot/i })).toBeVisible()
    await expect(page.getByText('Come to a meeting').first()).not.toBeVisible()
  })

  test('?intent=ask skips chooser and shows contact form', async ({ page }) => {
    await page.goto('/get-started?intent=ask')
    await expect(page.getByRole('textbox', { name: /your name/i })).toBeVisible()
  })

  test('/register renders the member self-registration form', async ({ page }) => {
    await page.goto('/register')
    await expect(page.getByRole('heading', { name: /create your account/i })).toBeVisible()
    await expect(page.getByLabel(/first name/i)).toBeVisible()
    await expect(page.getByLabel(/last name/i)).toBeVisible()
    await expect(page.getByLabel(/email address/i)).toBeVisible()
    await expect(page.getByLabel(/choose a password/i)).toBeVisible()
    await expect(page.getByLabel(/phone/i)).toBeVisible()
    await expect(page.getByLabel(/short note/i)).toBeVisible()
  })

  test('/join without token redirects to /get-started', async ({ page }) => {
    await page.goto('/join')
    await expect(page).toHaveURL(/\/get-started/)
    await expect(page.getByText("I've joined the club")).toBeVisible()
  })

  test('/signup redirects to /get-started chooser', async ({ page }) => {
    await page.goto('/signup')
    await expect(page).toHaveURL(/\/get-started$/)
    await expect(page.getByText("I've joined the club")).toBeVisible()
  })

  test('/contact redirects to /get-started', async ({ page }) => {
    await page.goto('/contact')
    await expect(page).toHaveURL(/\/get-started/)
  })
})
