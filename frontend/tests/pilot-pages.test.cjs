// Migrated pages (Login, Dashboard, Products, Stock, Forecasting, Purchases, Sales): labels come from the locales, colours from the tokens.
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const root = path.join(__dirname, "..")
const read = (file) => fs.readFileSync(path.join(root, file), "utf8")
const locales = { fr: JSON.parse(read("locales/fr/translation.json")), en: JSON.parse(read("locales/en/translation.json")) }

const PILOT_FILES = [
  "src/pages/Login.tsx",
  "src/pages/Dashboard.tsx",
  "src/pages/Products.tsx",
  "src/components/products/ProductListPanel.tsx",
  "src/components/products/ProductAnalyticsPanel.tsx",
  "src/components/products/InventoryPanel.tsx",
  "src/components/products/CategoriesDialog.tsx",
  "src/components/operations/RecentMovements.tsx",
  "src/components/operations/OperationsUI.tsx",
  "src/pages/Stock.tsx",
  "src/components/stock/StockInventoryPanel.tsx",
  "src/components/stock/StockProductPanel.tsx",
  "src/components/stock/StockHistoryPanel.tsx",
  "src/components/stock/StockLevelsPanel.tsx",
  "src/components/stock/StockAlertsPanel.tsx",
  "src/pages/Forecasting.tsx",
  "src/pages/achat-vente/AchatPage.tsx",
  "src/pages/achat-vente/VentePage.tsx",
  "src/pages/achat-vente/MouvementsPage.tsx",
  "src/pages/achat-vente/RetoursPage.tsx",
  "src/pages/achat-vente/AnalysePage.tsx",
  "src/pages/Settings.tsx",
  "src/components/settings/BackupCard.tsx",
  "src/components/settings/FullImportCard.tsx",
  "src/components/settings/FullImportDialog.tsx",
  "src/components/settings/LlmSettings.tsx",
  "src/components/settings/LlmKeyCard.tsx",
  "src/components/settings/LlmModelCard.tsx",
  "src/components/settings/LlmUsageCard.tsx",
  "src/components/settings/LlmAssignDialog.tsx",
  "src/components/settings/LlmAssignmentAlert.tsx",
  "src/components/settings/LlmAssignmentSummary.tsx",
  "src/components/ConnectionBanner.tsx",
  "src/components/DraftNotice.tsx",
  "src/pages/Suppliers.tsx",
  "src/pages/AdminUsers.tsx",
  "src/pages/AdminPortal.tsx",
  "src/pages/Register.tsx",
  "src/components/ProductForm.tsx",
  "src/components/SupplierForm.tsx",
  "src/components/ImportSupplierForm.tsx",
  "src/components/ImportModal.tsx",
  "src/components/FileImportDialog.tsx",
  "src/pages/Notifications.tsx",
  "src/pages/NotFound.tsx",
  "src/pages/ProductDetails.tsx",
  "src/components/DeleteConfirmationModal.tsx",
  "src/components/suppliers/SupplierStats.tsx",
  "src/components/suppliers/SupplierAnalytics.tsx",
  "src/components/suppliers/SupplierMetrics.tsx",
  "src/components/achat-vente/LedgerUI.tsx",
  "src/components/achat-vente/OrderLines.tsx",
  "src/components/achat-vente/format.ts",
  "src/pages/DashboardAdmin.tsx",
  "src/pages/Profile.tsx",
  "src/pages/ProductManagerPage.tsx",
  "src/components/ProductManagerEntree.tsx",
  "src/components/ProductManagerSortie.tsx",
  "src/components/stock-manager/ProductSearchCombobox.tsx",
  "src/pages/AIModels.tsx",
  "src/pages/DataManagement.tsx",
  "src/pages/Reports.tsx",
  "src/components/GenerateReportModal.tsx",
  "src/components/ReportsDetails.tsx",
  "src/components/Chatbot.tsx",
  "src/components/ChatHeader.tsx",
  "src/components/ChatMessage.tsx",
  "src/components/ChatInput.tsx",
  "src/components/SkeletonLoader.tsx",
  "src/components/CategoryForm.tsx",
  "src/components/JobTray.tsx",
  "src/components/ErrorBoundary.tsx",
  "src/components/ui/sidebar.tsx",
  "src/pages/Settings.tsx",
]

/** Resolve a dotted key, accepting i18next plural forms (key_one, key_other). */
function resolve(locale, key) {
  const parts = key.split(".")
  const last = parts.pop()
  let node = locale
  for (const part of parts) node = node?.[part]
  if (!node || typeof node !== "object") return undefined
  return node[last] ?? node[`${last}_other`]
}

function keysUsed(source) {
  const keys = new Set()
  for (const [, key] of source.matchAll(/\bt\(\s*"([\w.]+)"/g)) keys.add(key)
  for (const [, key] of source.matchAll(/i18nKey="([\w.]+)"/g)) keys.add(key)
  return keys
}

test("every literal translation key used by the pilot pages exists in fr and en", () => {
  let total = 0
  for (const file of PILOT_FILES) {
    for (const key of keysUsed(read(file))) {
      total++
      for (const [name, locale] of Object.entries(locales)) {
        assert.equal(typeof resolve(locale, key), "string", `${file}: "${key}" missing in ${name}`)
      }
    }
  }
  assert.ok(total > 150, `expected the pilot pages to be translated, found ${total} keys`)
})

test("template keys resolve for every value they can take", () => {
  const expansions = [
    ...["day", "month", "year"].flatMap((range) => [`products.analytics.ranges.${range}`, `products.analytics.trendsDescription.${range}`]),
    ...["inbound", "outbound", "net"].map((key) => `products.analytics.${key}`),
    ...["shortfall", "surplus", "match"].map((key) => `products.inventory.gapStatus.${key}`),
    ...["product", "category", "price", "quantity", "status"].map((key) => `products.list.columns.${key}`),
    ...["IN", "OUT", "RETURN", "SCRAP", "ADJUSTMENT", "ALLOCATION"].map((key) => `movements.types.${key}`),
    ...["IN", "OUT", "ADJUSTMENT", "RETURN", "SCRAP"].map((key) => `stock.history.types.${key}`),
    ...["rupture", "critical", "warning", "inStock"].map((key) => `stock.status.${key}`),
    ...["critical", "order_now", "monitor", "sufficient"].map((key) => `forecasting.status.${key}`),
    ...["HAUTE", "MOYENNE", "BASSE"].map((key) => `forecasting.priority.${key}`),
    ...["pending", "delivered", "cancelled"].map((key) => `ledger.status.${key}`),
    ...["unpaid", "partial", "paid"].map((key) => `ledger.payment.${key}`),
    ...["cash", "transfer", "cheque", "other"].map((key) => `ledger.paymentModes.${key}`),
    ...["Particulier", "Professionnel", "Grossiste", "VIP/Fidélisé"].map((key) => `sales.segments.${key}`),
    ...["Normal", "Crédit"].map((key) => `sales.types.${key}`),
    ...["purchases", "sales", "refunds"].map((key) => `analysis.flows.${key}`),
    ...["teal", "blue", "green", "purple", "orange"].map((key) => `settingsPage.appearance.accents.${key}`),
    ...["call", "email", "meeting"].map((key) => `suppliers.performance.types.${key}`),
    ...["en_stock", "stock_faible", "critique", "rupture"].map((key) => `products.status.${key}`),
    ...["admin", "stockManager", "analyst", "user", "guest"].map((key) => `adminUsers.roles.${key}`),
    ...["info", "media", "pricing"].map((key) => `productForm.steps.${key}`),
    ...["valid", "errors", "total"].map((key) => `supplierImport.stats.${key}`),
    ...["critical", "high", "basic"].map((key) => `notificationsPage.priority.${key}`),
    ...["stock", "alert", "order"].map((key) => `notificationsPage.types.${key}`),
    ...["reliable", "watch", "unreliable", "indicative", "unavailable"].map((key) => `aiModels.verdict.levels.${key}`),
    ...["no_history", "insufficient_history", "other"].map((key) => `aiModels.missing.reasons.${key}`),
    ...["DONE", "PARTIAL"].map((key) => `aiModels.details.states.${key}`),
    ...["chat", "ocr", "probe"].map((key) => `settingsPage.ai.usage.features.${key}`),
    ...["noVision", "unconfirmed"].flatMap((key) => [`settingsPage.ai.assign.result.${key}`, `settingsPage.ai.assign.result.${key}Title`]),
    ...["ocr", "chat"].flatMap((key) => [`settingsPage.ai.assign.label_${key}`, `settingsPage.ai.assign.lost_${key}`, `settingsPage.ai.assign.option_${key}`, `settingsPage.ai.model.badge.${key}`]),
    ...["api", "probe", "table"].map((key) => `settingsPage.ai.model.source.${key}`),
    ...["yes", "no", "unknown"].map((key) => `settingsPage.ai.model.vision.${key}`),
    ...["7d", "30d"].map((key) => `settingsPage.ai.usage.period_${key}`),
    ...["requests", "tokens", "inputTokens", "outputTokens", "retryAfter", "other"].map((key) => `settingsPage.ai.quotas.kinds.${key}`),
    ...["limit", "remaining", "reset"].map((key) => `settingsPage.ai.quotas.fields.${key}`),
    ...["notConfigured", "active", "off", "chooseModel"].map((key) => `chat.ai.${key}`),
    ...["enabledToast", "disabledToast"].map((key) => `settingsPage.ai.chat.${key}`),
    ...["DONE", "PENDING", "SYNC", "ERROR", "unknown"].map((key) => `dataPage.states.${key}`),
    ...["supplier", "produit", "categorie", "generer"].map((key) => `dataPage.targets.${key}`),
    ...["inventory-summary","detailed-entries-summary","detailed-out-summary","forecast-analysis","Inventory-analysis","Inventoryin-analysis"].flatMap((id) => [`reportsPage.items.${id}.name`, `reportsPage.items.${id}.description`]),
    ...["all", "stocks", "inventory", "users"].map((key) => `reportsPage.categories.${key}`),
    ...["done", "running", "failed", "unknown"].map((key) => `reportsPage.status.${key}`),
    ...["movements", "alerts", "forecast"].map((key) => `reportsPage.types.${key}`),
    // report_type values stored by apps/reports/views.py (the history shows them translated)
    ...["MouvementStock", "Inventaire", "Produits", "Utilisateurs"].map((key) => `reportsPage.tables.${key}`),
    ...["pdf", "csv"].map((key) => `reportsPage.formats.${key}`),
    ...["QUEUED", "RUNNING", "NEEDS_REVIEW", "DONE", "PARTIAL", "FAILED"].map((key) => `jobs.status.${key}`),
    ...["ocr", "forecast", "import"].map((key) => `jobs.kinds.${key}`),
    // Every unit offered by the product form has a name in both languages.
    ...[...fs.readFileSync(path.join(__dirname, "../src/types/unites_mesures.ts"), "utf8").matchAll(/"symbol":\s*"([^"]+)"/g)].map((m) => `units.${m[1]}`),
  ]
  for (const key of expansions) {
    for (const [name, locale] of Object.entries(locales)) assert.equal(typeof resolve(locale, key), "string", `"${key}" missing in ${name}`)
  }
})

test("report dialog only offers formats the backend produces", () => {
  // apps/reports/views.py builds CSV and PDF only: anything else comes back as a PDF.
  const formats = read("src/components/GenerateReportModal.tsx").match(/const FORMATS = \[([^\]]*)\]/)
  assert.ok(formats, "FORMATS list not found")
  assert.deepEqual([...formats[1].matchAll(/"(\w+)"/g)].map((match) => match[1]), ["pdf", "csv"])
  assert.doesNotMatch(read("src/pages/Reports.tsx"), /["']excel["']/)
})

test("login validation messages are translation keys", () => {
  const schema = read("src/lib/validations/auth.ts").split("export const registerSchema")[0]
  const keys = [...schema.matchAll(/"(login\.validation\.\w+)"/g)].map((match) => match[1])
  assert.equal(keys.length, 4)
  for (const key of keys) for (const locale of Object.values(locales)) assert.equal(typeof resolve(locale, key), "string", key)
})

test("pilot pages use theme tokens, not hard-coded palette colours", () => {
  const palette = /\b(?:bg|text|border|from|to)-(?:red|blue|green|orange|amber|yellow|indigo|emerald|purple|violet|gray|slate)-\d{2,3}\b/
  for (const file of PILOT_FILES) {
    const source = read(file)
    assert.doesNotMatch(source, palette, `${file} uses a Tailwind palette colour`)
    assert.doesNotMatch(source, /#[0-9a-fA-F]{6}\b|rgba?\(/, `${file} uses a literal colour`)
  }
})

test("migrated files carry no hard-coded French in text nodes or labelling attributes", () => {
  const textNode = />[^<>{}\n]*[À-ÿ][^<>{}\n]*</
  const attribute = /\b(?:aria-label|placeholder|title)="[^"]*[À-ÿ][^"]*"/
  for (const file of PILOT_FILES.filter((name) => name.endsWith(".tsx"))) {
    const source = read(file)
    assert.doesNotMatch(source, textNode, `${file} has a French text node`)
    assert.doesNotMatch(source, attribute, `${file} has a French label attribute`)
  }
})

test("page headings no longer carry an eyebrow", () => {
  for (const file of ["src/components/operations/OperationsUI.tsx", "src/pages/Login.tsx"]) {
    assert.doesNotMatch(read(file), /ops-eyebrow/, file)
  }
})

test("status pills and the attention card read the status containers", () => {
  const css = read("src/operations.css")
  for (const tone of ["danger", "warning", "success", "neutral"]) {
    const rule = css.match(new RegExp(`\\.ops-pill\\[data-tone="${tone}"\\] \\{([^}]*)\\}`))
    assert.ok(rule, `missing pill tone ${tone}`)
    assert.doesNotMatch(rule[1], /#[0-9a-fA-F]{3,6}/, `pill tone ${tone} is hard-coded`)
  }
  assert.doesNotMatch(css, /\.ops-attention/, "the one-sided attention bar should be gone")
})

test("register validation messages are translation keys", () => {
  const source = read("src/lib/validations/auth.ts")
  const schema = source.slice(source.indexOf("export const registerSchema"), source.indexOf("export type RegisterFormData"))
  assert.doesNotMatch(schema, /"[A-ZÀ-Ý][^"]*\s[^"]*"/, "registerSchema still has a literal sentence")
  const keys = [...schema.matchAll(/"(register\.validation\.\w+)"/g)].map((match) => match[1])
  assert.equal(keys.length, 13)
  for (const key of keys) for (const locale of Object.values(locales)) assert.equal(typeof resolve(locale, key), "string", key)
})

test("notifications read the DRF resource, not the router root", () => {
  // `/api/notifications/` is the DefaultRouter index ({ alertes, notifications }): the list was always empty and item PATCH/DELETE answered 404.
  const page = read("src/pages/Notifications.tsx")
  const header = read("src/components/Header.tsx")
  assert.match(page, /\/api\/notifications\/notifications\//)
  assert.doesNotMatch(page, /\/api\/notifications\/\$\{id\}/)
  assert.doesNotMatch(page, /\$\{API_ORIGIN\}\/api\/notifications\/`/)
  assert.match(header, /'\/notifications\/notifications\/'/)
})

test("detail dialogs carry an accessible description in both locales", () => {
  for (const key of ["purchases", "sales", "refunds"]) {
    for (const lang of ["fr", "en"]) assert.ok(locales[lang][key].detail.description, `${lang}.${key}.detail.description`)
  }
})

test("one import dialog serves products and stock movements", () => {
  assert.ok(!fs.existsSync(path.join(root, "src/components/ImportModalGenerer.tsx")))
  assert.match(read("src/pages/Products.tsx"), /<ImportModal target="produit"/)
  assert.match(read("src/pages/Stock.tsx"), /<ImportModal\s+target="generer"/)
  assert.match(read("src/App.tsx"), /path="\/product" element=\{<Navigate to="\/products" replace \/>\}/)
})

test("the empty alerts page is gone: its address leads to Stock › Alertes", () => {
  assert.ok(!fs.existsSync(path.join(root, "src/pages/Alerts.tsx")))
  assert.match(read("src/App.tsx"), /path="\/alerts" element=\{<Navigate to="\/stock\?vue=alertes" replace \/>\}/)
  assert.doesNotMatch(read("src/components/AppSidebar.tsx"), /url: "\/alerts"/)
})

test("the company name saved in Settings shows under the brand at once", () => {
  const sidebar = read("src/components/AppSidebar.tsx")
  assert.match(sidebar, /useSystemSettings\(\)/)
  assert.match(sidebar, /\{brandSubtitle\}/)
  assert.match(read("src/pages/Settings.tsx"), /queryClient\.setQueryData\(SYSTEM_SETTINGS_KEY, data\)/)
})

test("notifications: mark all as read, and the bell follows the page", () => {
  const page = read("src/pages/Notifications.tsx")
  assert.match(page, /\$\{NOTIFICATIONS_URL\}tout_marquer_lu\//)
  assert.match(page, /announceUnreadNotifications\(unreadCount\)/)
  assert.match(read("src/components/Header.tsx"), /onUnreadNotifications\(/)
  for (const lang of ["fr", "en"]) {
    assert.equal(locales[lang].nav.items.dashboardAdmin, locales[lang].activityPage.title, `${lang}: menu label matches the page title`)
    assert.notEqual(locales[lang].activityPage.journal, locales[lang].activityPage.title, `${lang}: section heading differs from the page title`)
  }
})

test("account form takes the focus when it opens and gives it back when it closes", () => {
  const page = read("src/pages/AdminUsers.tsx")
  assert.match(page, /<Input ref=\{firstFieldRef\} id="au-first"/)
  assert.match(page, /firstFieldRef\.current\?\.focus\(\)/)
  assert.match(page, /trigger\.focus\(\)/)
})

test("only administrators see the backup card, which reads and triggers the backup API", () => {
  const card = read("src/components/settings/BackupCard.tsx")
  assert.match(card, /api\.get<BackupStatus>\("\/core\/backups\/"\)/)
  assert.match(card, /api\.post<BackupRunInfo>\("\/core\/backups\/run\/"\)/)
  assert.match(card, /destination_kind === "local"[\s\S]*settingsPage\.backup\.localOnly/, "a PC-only copy is flagged")
  assert.match(read("src/pages/Settings.tsx"), /\{user\?\.role === ADMIN_ROLE && <BackupCard \/>\}/)
})

test("the shell warns when the server is unreachable and long entries keep a local draft", () => {
  assert.match(read("src/components/Layout.tsx"), /<ConnectionBanner \/>/)
  const draft = read("src/hooks/useFormDraft.ts")
  assert.match(draft, /`\$\{PREFIX\}\$\{user\.id\}:\$\{name\}`/, "drafts are scoped to the signed-in user")
  assert.match(draft, /MAX_AGE_MS = 7 \* 24/)
  for (const [file, name] of [
    ["src/pages/achat-vente/AchatPage.tsx", "achat"],
    ["src/pages/achat-vente/VentePage.tsx", "vente"],
    ["src/components/ProductManagerEntree.tsx", "entree-stock"],
    ["src/components/ProductManagerSortie.tsx", "sortie-stock"],
  ]) {
    const source = read(file)
    assert.match(source, new RegExp(`useFormDraft<[^>]+>\\("${name}"`), `${file} keeps a draft`)
    assert.match(source, /<DraftNotice restoredAt=\{draft\.restoredAt\}/, `${file} announces a restored draft`)
    assert.match(source, /draft\.clear\(\)/, `${file} drops the draft once sent`)
    assert.match(source, /disabled=\{[^}]*!online\}/, `${file} blocks sending while offline`)
  }
})

test("product and supplier creation keep a draft; editing does not; sign-out purges every draft", () => {
  for (const [file, name, editing] of [
    ["src/components/ProductForm.tsx", "produit", "Boolean(initialData)"],
    ["src/components/SupplierForm.tsx", "fournisseur", "Boolean(supplier)"],
  ]) {
    const source = read(file)
    assert.match(source, new RegExp(`useFormDraft<[^>]+>\\("${name}"`), `${file} keeps a draft`)
    assert.ok(source.includes(`editing: ${editing}`), `${file} keeps no draft while editing`)
    assert.match(source, /isValid: is\w+Draft/, `${file} checks the shape of a restored draft`)
    assert.match(source, /draft\.markSubmitted\(\)/, `${file} drops the draft once sent`)
    assert.match(source, /const cancel = \(\) => \{ draft\.clear\(\)/, `${file} drops the draft on cancel`)
    assert.match(source, /<DraftNotice restoredAt=\{draft\.restoredAt\}/)
  }
  const auth = read("src/contexts/AuthContext.tsx")
  assert.equal((auth.match(/clearAllFormDrafts\(\)/g) || []).length, 3, "logout, expired session and 401 at start-up purge drafts")
  for (const file of ["src/pages/Login.tsx", "src/pages/Register.tsx", "src/pages/AdminPortal.tsx", "src/pages/AdminUsers.tsx"]) {
    assert.doesNotMatch(read(file), /useFormDraft/, `${file} never keeps a draft`)
  }
})
