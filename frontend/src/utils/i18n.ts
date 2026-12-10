import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import fr from "../../locales/fr/translation.json"
import en from "../../locales/en/translation.json"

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
    lng: "fr",            
    fallbackLng: "fr",
    interpolation: {
      escapeValue: false
    }
  })

export default i18n