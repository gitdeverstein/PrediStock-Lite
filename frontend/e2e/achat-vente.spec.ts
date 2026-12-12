/**
 * Interactions entre les pages du module « Achats & Ventes » : ce qui est fait sur une page
 * doit se voir sur les autres. Ces tests figent le comportement actuel.
 */
import { expect, test, type Page } from "@playwright/test"
import { ariary, createPurchase, createSale, deleteRow, goTo, metric, openModule, row, rowAction, search } from "./helpers"

/** Total affiché par l'analyse quand on la filtre sur un produit. */
async function expectAnalysis(page: Page, product: string, label: "Total des achats" | "Total des ventes", amount: number) {
  await goTo(page, "Analyse")
  await search(page, "Rechercher un produit", product)
  await expect(metric(page, label)).toHaveText(ariary(amount))
}

async function searchTransactions(page: Page, reference: string) {
  await goTo(page, "Transactions")
  await search(page, "Rechercher une transaction", reference)
}

/** Stock proposé par le formulaire de vente ; un produit en rupture n'est pas sélectionnable. */
async function expectSaleStock(page: Page, product: string, stock: number) {
  await goTo(page, "Ventes")
  await page.getByRole("button", { name: "Nouvelle vente" }).click()
  const dialog = page.getByRole("dialog")
  const option = dialog.locator("option", { hasText: product })
  await expect(option).toContainText(`(stock ${stock})`)
  if (stock > 0) await expect(option).toBeEnabled()
  else await expect(option).toBeDisabled()
  await dialog.getByRole("button", { name: "Annuler" }).click()
  await expect(dialog).toBeHidden()
}

test.beforeEach(async ({ page }) => {
  await openModule(page)
})

test("un achat livré apparaît dans les transactions et l'analyse", async ({ page }) => {
  const product = "E2E achat livre"
  const reference = await createPurchase(page, product, 5)
  await expect(row(page, reference)).toContainText("En attente")
  // Tant qu'il n'est pas livré, l'achat ne compte nulle part.
  await expectAnalysis(page, product, "Total des achats", 0)
  await searchTransactions(page, reference)
  await expect(page.getByText("Aucune transaction trouvée.")).toBeVisible()

  await goTo(page, "Achats")
  await rowAction(page, reference, "Marquer comme livré")
  await expect(row(page, reference)).toContainText("Livré")

  await searchTransactions(page, reference)
  await expect(row(page, reference)).toHaveCount(1)
  await expect(row(page, reference)).toContainText(product)
  await expect(row(page, reference)).toContainText("+5")
  await expectAnalysis(page, product, "Total des achats", 5000)
})

test("un achat payé puis annulé devient un remboursement à encaisser, visible sur toutes les pages", async ({ page }) => {
  const product = "E2E achat annule"
  // Témoin : une commande à laquelle on ne touche pas, pour savoir que la liste est chargée.
  const control = await createPurchase(page, product, 1)
  const reference = await createPurchase(page, product, 3)
  await rowAction(page, reference, "Marquer comme payé")
  await rowAction(page, reference, "Marquer comme livré")
  await rowAction(page, reference, "Annuler la commande")
  // Comportement actuel : la ligne reste affichée « Annulé » tant qu'on ne quitte pas la page.
  await expect(row(page, reference)).toContainText("Annulé")

  await goTo(page, "Remboursements")
  await expect(row(page, reference)).toContainText("Achat")
  await expect(row(page, reference)).toContainText("Non réglé")
  await expect(metric(page, "À encaisser")).toHaveText(ariary(3000))

  // De retour sur Achats, la commande remboursée n'est plus listée.
  await goTo(page, "Achats")
  await expect(row(page, control)).toBeVisible()
  await expect(row(page, reference)).toHaveCount(0)

  await searchTransactions(page, reference)
  await expect(row(page, reference).filter({ hasText: "Remb. à encaisser" })).toHaveCount(1)

  await goTo(page, "Analyse")
  await expect(metric(page, "Remboursements en cours")).toHaveText(ariary(3000))
  await search(page, "Rechercher un produit", product)
  await expect(metric(page, "Total des achats")).toHaveText(ariary(0))

  await goTo(page, "Remboursements")
  await page.getByRole("button", { name: `Régler ${reference}` }).click()
  await expect(row(page, reference)).toContainText("Réglé")
  await expect(metric(page, "À encaisser")).toHaveText(ariary(0))

  await goTo(page, "Analyse")
  await expect(metric(page, "Remboursements en cours")).toHaveText(ariary(0))
  await searchTransactions(page, reference)
  await expect(row(page, reference).filter({ hasText: "Remb. à encaisser" })).toHaveCount(1)
})

test("un achat livré rend vendable un produit en rupture", async ({ page }) => {
  const product = "E2E reappro"
  await expectSaleStock(page, product, 0)

  await goTo(page, "Achats")
  const reference = await createPurchase(page, product, 7)
  await rowAction(page, reference, "Marquer comme livré")

  await expectSaleStock(page, product, 7)
})

test("une vente livrée sort du stock et apparaît dans les transactions et l'analyse", async ({ page }) => {
  const product = "E2E vente livree"
  await goTo(page, "Ventes")
  const reference = await createSale(page, product, 4)
  await expectAnalysis(page, product, "Total des ventes", 0)

  await goTo(page, "Ventes")
  await rowAction(page, reference, "Marquer comme livré")
  await expect(row(page, reference)).toContainText("Livré")

  await searchTransactions(page, reference)
  await expect(row(page, reference)).toHaveCount(1)
  await expect(row(page, reference)).toContainText(product)
  await expect(row(page, reference)).toContainText("-4")
  await expectAnalysis(page, product, "Total des ventes", 4000)
  await expectSaleStock(page, product, 16)
})

test("une vente payée puis annulée devient un remboursement à verser et rend le stock", async ({ page }) => {
  const product = "E2E vente annulee"
  await goTo(page, "Ventes")
  const control = await createSale(page, product, 1)
  const reference = await createSale(page, product, 2)
  await rowAction(page, reference, "Marquer comme payé")
  await rowAction(page, reference, "Marquer comme livré")
  // Comportement actuel (défaut connu) : sans quitter la page, le formulaire propose encore l'ancien stock.
  await expectSaleStock(page, product, 20)
  await goTo(page, "Transactions")
  await expectSaleStock(page, product, 18)
  await rowAction(page, reference, "Annuler la vente")

  await goTo(page, "Remboursements")
  await expect(row(page, reference)).toContainText("Vente")
  await expect(row(page, reference)).toContainText("Non réglé")
  await expect(metric(page, "À rembourser")).toHaveText(ariary(2000))

  // Depuis le remboursement, on consulte la vente d'origine.
  await page.getByRole("button", { name: `Voir la transaction source de ${reference}` }).click()
  const source = page.getByRole("dialog")
  await expect(source).toContainText(product)
  await page.keyboard.press("Escape")
  await expect(source).toBeHidden()

  await goTo(page, "Ventes")
  await expect(row(page, control)).toBeVisible()
  await expect(row(page, reference)).toHaveCount(0)
  await expectSaleStock(page, product, 20)

  await searchTransactions(page, reference)
  await expect(row(page, reference).filter({ hasText: "Remb. à verser" })).toHaveCount(1)

  await goTo(page, "Remboursements")
  await page.getByRole("button", { name: `Régler ${reference}` }).click()
  await expect(row(page, reference)).toContainText("Réglé")
  await goTo(page, "Analyse")
  await expect(metric(page, "Remboursements en cours")).toHaveText(ariary(0))
})

test("supprimer un achat livré retire la commande, son montant et son stock", async ({ page }) => {
  const product = "E2E achat supprime"
  const reference = await createPurchase(page, product, 6)
  await rowAction(page, reference, "Marquer comme livré")
  await expectAnalysis(page, product, "Total des achats", 6000)
  await expectSaleStock(page, product, 6)

  await goTo(page, "Achats")
  await deleteRow(page, reference)
  await expect(row(page, reference)).toHaveCount(0)

  await expectAnalysis(page, product, "Total des achats", 0)
  await expectSaleStock(page, product, 0)
})
