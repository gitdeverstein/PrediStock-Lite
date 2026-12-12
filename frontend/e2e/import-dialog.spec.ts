/** La boîte d'import complet garde le focus clavier, même quand on clique à côté. */
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"

const WORKBOOK = fileURLToPath(new URL("../../test-data/predistock_donnees_completes.xlsx", import.meta.url))

const clickOutside = (page: Page) => page.mouse.click(5, 5)

const focusIsInDialog = (page: Page) =>
  page.evaluate(() => document.querySelector('[role="alertdialog"]')?.contains(document.activeElement) ?? false)

test("un clic à côté de la boîte d'import ne fait pas sortir le focus", async ({ page }) => {
  await page.goto("/settings")
  await page.getByTestId("full-import-file").setInputFiles(WORKBOOK)
  const dialog = page.getByRole("alertdialog")

  // Avec des boutons : le focus reste sur l'action sans risque.
  const cancel = dialog.getByRole("button", { name: "3. Annuler" })
  await expect(cancel).toBeFocused()
  await clickOutside(page)
  await expect(cancel).toBeFocused()

  // Pendant l'écriture, la boîte n'a plus aucun bouton. Sans « qcluster », l'import reste en attente
  // et la boîte reste dans cet état ; rien n'est écrit dans la base.
  await dialog.getByRole("button", { name: "2. Ajouter les données" }).click()
  await dialog.getByRole("button", { name: "Ajouter", exact: true }).click()
  await expect(dialog.getByRole("progressbar")).toBeVisible()
  await expect.poll(() => focusIsInDialog(page)).toBe(true)

  await clickOutside(page)
  expect(await focusIsInDialog(page), "focus après un clic à côté").toBe(true)
  for (const key of ["Tab", "Shift+Tab", "Escape"]) {
    await page.keyboard.press(key)
    await expect(dialog).toBeVisible()
    expect(await focusIsInDialog(page), `focus après ${key}`).toBe(true)
  }
})
