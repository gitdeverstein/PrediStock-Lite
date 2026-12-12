import { expect, test } from "@playwright/test"

test("le chat répond en une phrase pour un produit et résume les listes", async ({ page }) => {
  await page.goto("/buy-sell/achats")
  await page.getByRole("button", { name: /assistant/i }).click()
  const log = page.getByRole("log")
  const input = page.getByLabel("Votre message")
  const ask = async (question: string) => {
    await input.fill(question)
    await input.press("Enter")
    await expect(input).toBeEnabled()
  }

  await ask("catégorie de E2E vente livree")
  await expect(log).toContainText("E2E vente livree est dans la catégorie E2E.")
  await expect(log.locator("table")).toHaveCount(0)

  await ask("liste des produits")
  await expect(log).toContainText("6 produits actifs.")
  await expect(log.locator("tbody tr")).toHaveCount(5)
  await log.getByRole("button", { name: "Voir la ligne suivante" }).click()
  await expect(log.locator("tbody tr")).toHaveCount(6)

  // La date de lecture est donnée à la minute.
  await expect(log.locator("time").last()).toHaveText(/\d\d:\d\d$/)
})
