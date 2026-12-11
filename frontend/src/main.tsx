import { createRoot } from 'react-dom/client'
import App from './App.tsx'
// Self-hosted variable font (weights 200–800, normal style only): no CDN, works offline.
import '@fontsource-variable/plus-jakarta-sans/wght.css'
import './index.css'
import { i18nReady } from "./utils/i18n.ts"

// Waits for the starting language (immediate in French, one small request in English).
void i18nReady.then(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
