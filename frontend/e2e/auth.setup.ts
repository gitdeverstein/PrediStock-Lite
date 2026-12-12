import { expect, test as setup } from "@playwright/test"

// Une seule connexion pour toute la suite : la limite de tentatives de l'API reste active.
setup("connexion de l'administrateur", async ({ page }) => {
  await page.goto("/login")
  await page.locator("#email").fill("e2e@example.invalid")
  await page.locator("#password").fill(process.env.E2E_PASSWORD ?? "")
  await page.locator("#password").press("Enter")
  await expect(page).toHaveURL(/dashboard/)
  await page.context().storageState({ path: "e2e/.auth/admin.json" })
})
