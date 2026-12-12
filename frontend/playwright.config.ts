import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "@playwright/test"

// Ports distincts de ceux du développement (8000, 5173) : les tests ne touchent pas vos serveurs.
const API_PORT = process.env.E2E_API_PORT ?? "8100"
const APP_PORT = process.env.E2E_APP_PORT ?? "5180"
const API = `http://localhost:${API_PORT}`
const APP = `http://localhost:${APP_PORT}`

const backend = fileURLToPath(new URL("../backend/", import.meta.url))

function findPython(): string {
  const candidates = ["venv-django/Scripts/python.exe", "venv-django/bin/python", "venv/Scripts/python.exe", "venv/bin/python"]
  const found = candidates.map(candidate => path.join(backend, candidate)).find(candidate => existsSync(candidate))
  return process.env.E2E_PYTHON ?? found ?? "python"
}

// Mot de passe du compte jetable, tiré à chaque lancement (hérité par les processus de test).
process.env.E2E_PASSWORD ??= `${randomBytes(18).toString("base64url")}aA1!`

export default defineConfig({
  testDir: "./e2e",
  // Une seule base partagée : les tests s'exécutent l'un après l'autre.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: APP,
    locale: "fr-FR",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [
    { name: "login", testMatch: /auth\.setup\.ts/ },
    { name: "achat-vente", testMatch: /.*\.spec\.ts/, dependencies: ["login"], use: { storageState: "e2e/.auth/admin.json" } },
  ],
  webServer: [
    {
      command: `"${findPython()}" -X utf8 "${path.join(backend, "scripts", "e2e_server.py")}"`,
      url: `${API}/api/accounts/csrf/`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        E2E_DIR: path.join(os.tmpdir(), "predistock-e2e"),
        E2E_PORT: API_PORT,
        CORS_ALLOWED_ORIGINS: APP,
      },
    },
    {
      command: `npx vite --port ${APP_PORT} --strictPort --host localhost`,
      url: APP,
      reuseExistingServer: false,
      env: { VITE_API_URL: API },
    },
  ],
})
