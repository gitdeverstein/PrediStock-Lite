/// <reference lib="dom" />
import { expect, type Locator, type Page, type Response } from "@playwright/test"

type Section = "Achats" | "Ventes" | "Remboursements" | "Analyse" | "Transactions"

const PAGES: Record<Section, { path: string; heading: string; data: RegExp[] }> = {
  Achats: { path: "achats", heading: "Achats", data: [/commandes\/bon-commande\/$/, /commandes\/remboursements\/$/] },
  Ventes: { path: "ventes", heading: "Ventes", data: [/commandes\/donnee-vente\/$/, /commandes\/remboursements\/$/, /catalogue\/products\/$/] },
  Remboursements: { path: "retours", heading: "Remboursements", data: [/commandes\/remboursements\/$/] },
  Analyse: { path: "analyse", heading: "Analyse financière", data: [/commandes\/bon-commande\/$/, /commandes\/donnee-vente\/$/, /commandes\/remboursements\/$/] },
  Transactions: { path: "mouvements", heading: "Transactions", data: [/stock\/mouvements\/$/, /commandes\/remboursements\/$/] },
}

/**
 * Exécute une navigation puis attend les données de la page. Sans cela, une vérification
 * d'absence (« aucune ligne », « total à zéro ») réussirait sur un écran encore vide.
 */
async function settle(page: Page, section: Section, navigate: () => Promise<unknown>) {
  const { heading, data } = PAGES[section]
  const responses = data.map(url => page.waitForResponse(response => url.test(response.url()) && response.ok()))
  await navigate()
  await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible()
  await Promise.all(responses.map(async response => (await response).finished()))
  // Laisse React afficher ce qui vient d'arriver.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
}

/** Point de départ d'un test. Ensuite, on ne navigue plus que par le menu. */
export async function openModule(page: Page) {
  await settle(page, "Achats", () => page.goto("/buy-sell/achats"))
}

/**
 * Navigation sans rechargement : le cache partagé entre les pages est donc testé aussi.
 * Cliquer sur la page déjà ouverte ne la recharge pas, comme pour un utilisateur.
 */
export async function goTo(page: Page, section: Section) {
  const link = page.locator('[data-sidebar="sidebar"]').getByRole("link", { name: section, exact: true })
  if (page.url().endsWith(`/buy-sell/${PAGES[section].path}`)) await link.click()
  else await settle(page, section, () => link.click())
}

/** Ligne d'un tableau qui contient ce texte. */
export const row = (page: Page, text: string): Locator => page.locator("tbody tr").filter({ hasText: text })

/** Valeur affichée par la carte d'indicateur portant ce libellé. */
export const metric = (page: Page, label: string): Locator =>
  page.locator(".ops-metric").filter({ has: page.getByText(label, { exact: true }) }).locator(".ops-number")

/** Montant en ariary tel que l'affiche l'application, quel que soit le caractère d'espacement. */
export const ariary = (amount: number): RegExp =>
  new RegExp(`^${amount < 0 ? "-" : ""}${Math.abs(amount).toLocaleString("en-US").replaceAll(",", "\\s?")}\\sAr$`)

const succeeded = (method: string, path: RegExp) => (response: Response) =>
  response.request().method() === method && path.test(response.url()) && response.ok()

async function referenceOf(response: Response, field: "numero_commande" | "numero_vente"): Promise<string> {
  const body = await response.json() as Record<string, unknown> & { data?: Record<string, unknown> }
  const reference = (body.data ?? body)[field]
  expect(reference, `référence ${field} renvoyée par l'API`).toBeTruthy()
  return String(reference)
}

export async function chooseProduct(dialog: Locator, product: string) {
  const select = dialog.getByLabel("Produit ou variante")
  const option = select.locator("option", { hasText: product })
  await expect(option).toBeAttached()
  await select.selectOption(await option.getAttribute("value") ?? "")
}

/** Saisit une commande fournisseur depuis la page Achats et renvoie sa référence. */
export async function createPurchase(page: Page, product: string, quantity: number): Promise<string> {
  await page.getByRole("button", { name: "Nouvelle commande" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Fournisseur", { exact: true }).selectOption({ label: "Fournisseur E2E" })
  await chooseProduct(dialog, product)
  await dialog.getByLabel("Quantité").fill(String(quantity))
  const created = page.waitForResponse(succeeded("POST", /commandes\/bon-commande\/$/))
  await dialog.getByRole("button", { name: "Valider la commande" }).click()
  const reference = await referenceOf(await created, "numero_commande")
  await expect(dialog).toBeHidden()
  await expect(row(page, reference)).toBeVisible()
  return reference
}

/** Saisit une vente depuis la page Ventes et renvoie sa référence. */
export async function createSale(page: Page, product: string, quantity: number): Promise<string> {
  await page.getByRole("button", { name: "Nouvelle vente" }).click()
  const dialog = page.getByRole("dialog")
  await chooseProduct(dialog, product)
  await dialog.getByLabel("Quantité").fill(String(quantity))
  const created = page.waitForResponse(succeeded("POST", /commandes\/donnee-vente\/$/))
  await dialog.getByRole("button", { name: "Confirmer la vente" }).click()
  const reference = await referenceOf(await created, "numero_vente")
  await expect(dialog).toBeHidden()
  await expect(row(page, reference)).toBeVisible()
  return reference
}

async function openRowMenu(page: Page, reference: string, item: string) {
  await page.getByRole("button", { name: `Actions pour ${reference}` }).click()
  await page.getByRole("menuitem", { name: item }).click()
}

/** Choisit une action du menu d'une ligne et attend que l'API l'ait enregistrée. */
export async function rowAction(page: Page, reference: string, item: string) {
  const saved = page.waitForResponse(succeeded("PATCH", /commandes\/(bon-commande|donnee-vente)\/\d+\/$/))
  await openRowMenu(page, reference, item)
  await saved
}

export async function deleteRow(page: Page, reference: string) {
  await openRowMenu(page, reference, "Supprimer l’enregistrement")
  const deleted = page.waitForResponse(succeeded("DELETE", /commandes\/(bon-commande|donnee-vente)\/\d+\/$/))
  await page.getByRole("button", { name: "Supprimer", exact: true }).click()
  await deleted
}

export async function search(page: Page, label: string, term: string) {
  await page.getByRole("searchbox", { name: label }).fill(term)
}
