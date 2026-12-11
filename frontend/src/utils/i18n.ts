import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import fr from "../../locales/fr/translation.json"
import { getSettings, subscribeSettings } from "@/lib/settings-store"

// French is the default and fallback language, so it ships with the app.
// English is fetched only when it is selected.
const loadEnglish = () => import("../../locales/en/translation.json").then((module) => module.default)

/** Adds the bundle of `language` if it is not loaded yet. */
async function ensureLanguage(language: string): Promise<void> {
  if (language !== "en" || i18n.hasResourceBundle("en", "translation")) return
  i18n.addResourceBundle("en", "translation", await loadEnglish())
}

const initialLanguage = getSettings().language

i18n
  .use(initReactI18next)
  .init({
    resources: {
      fr: { translation: fr }
    },
    partialBundledLanguages: true,
    // Interface language chosen in Settings (settings-store keeps it to "fr" or "en").
    lng: initialLanguage,
    fallbackLng: "fr",
    interpolation: {
      escapeValue: false
    }
  })

/** Resolves once the starting language can be shown; falls back to French if English fails to load. */
export const i18nReady: Promise<void> = ensureLanguage(initialLanguage).then(async () => {
  // `resolvedLanguage` est calculé avant l'arrivée du paquet anglais (repli sur « fr ») : on le recalcule,
  // sinon les nombres, les dates et la langue envoyée au chat restent en français.
  if (i18n.language === initialLanguage) await i18n.changeLanguage(initialLanguage)
}).catch(() => {
  void i18n.changeLanguage("fr")
})

const syncDocumentLanguage = (language: string) => {
  if (typeof document !== "undefined") document.documentElement.lang = language
}
syncDocumentLanguage(i18n.language)
i18n.on("languageChanged", syncDocumentLanguage)

// Follows the setting when it changes, here or in another tab.
subscribeSettings(() => {
  const { language } = getSettings()
  if (i18n.language === language) return
  ensureLanguage(language)
    .then(() => i18n.changeLanguage(language))
    .catch(() => {
      // Bundle unavailable (offline): keep the current language.
    })
})

export default i18n