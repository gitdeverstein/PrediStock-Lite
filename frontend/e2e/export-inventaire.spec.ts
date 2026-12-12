/** « Inventaire actuel » (Gestion des données) exporte tous les produits, sur toutes les pages. */
import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"

const product = (name: string, sku: string) =>
  ({ id: sku.length, name, sku, price: 10, current_stock: 5, stock_threshold: 2, is_active: true })

test("l'export de l'inventaire actuel réunit toutes les pages de produits", async ({ page }) => {
  // Liste simulée en deux pages : le serveur n'en renvoie jamais plus de 100 à la fois.
  await page.route("**/api/catalogue/products/**", async route => {
    const url = new URL(route.request().url())
    const second = url.searchParams.get("page") === "2"
    url.searchParams.set("page", "2")
    await route.fulfill({
      headers: {
        "access-control-allow-origin": (await route.request().allHeaders()).origin,
        "access-control-allow-credentials": "true",
      },
      json: {
        success: true,
        data: {
          results: [second ? product("Produit page deux", "P2") : product("Produit page une", "P1")],
          count: 2,
          next: second ? null : url.href,
        },
      },
    })
  })
  await page.goto("/data")
  await page.getByRole("tab", { name: "Exports" }).click()

  const downloading = page.waitForEvent("download")
  await page.getByRole("button", { name: "Inventaire actuel" }).click()
  const download = await downloading

  expect(download.suggestedFilename()).toMatch(/^inventaire_actuel_\d{2}_\d{2}_\d{4}\.csv$/)
  const csv = await readFile(await download.path(), "utf-8")
  expect(csv.trim().split("\n")).toHaveLength(3)
  expect(csv).toContain("Produit page une")
  expect(csv).toContain("Produit page deux")
})
