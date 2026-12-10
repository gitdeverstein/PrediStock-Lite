import { createRoot } from 'react-dom/client'
import App from './App.tsx'
// Self-hosted variable font (weights 200–800, normal style only): no CDN, works offline.
import '@fontsource-variable/plus-jakarta-sans/wght.css'
import './index.css'
import "./utils/i18n.ts"

createRoot(document.getElementById("root")!).render(<App />);
