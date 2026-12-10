import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import fr from "../../locales/fr/translation.json"
import en from "../../locales/en/translation.json"
import { getSettings, subscribeSettings } from "@/lib/settings-store"

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      fr: { translation: fr },
      es: {
        translation: {
          welcome: "Bienvenido a mi aplicación",
          logout: "Cerrar sesión"
        }
      },
      de: {
        translation: {
          welcome: "Willkommen in meiner Anwendung",
          logout: "Abmelden"
        }
      }
    },
    // Interface language chosen in Settings (settings-store keeps it to "fr" or "en").
    lng: getSettings().language,
    fallbackLng: "fr",
    interpolation: {
      escapeValue: false
    }
  })

const syncDocumentLanguage = (language: string) => {
  if (typeof document !== "undefined") document.documentElement.lang = language
}
syncDocumentLanguage(i18n.language)
i18n.on("languageChanged", syncDocumentLanguage)

// Follows the setting when it changes, here or in another tab.
subscribeSettings(() => {
  const { language } = getSettings()
  if (i18n.language !== language) void i18n.changeLanguage(language)
})

export default i18n