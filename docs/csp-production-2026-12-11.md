# En-tête CSP pour la production (testé le 2026-12-11)

À poser dans la configuration du **serveur web qui sert `frontend/dist`**, pas dans `index.html` : une balise `<meta>` casserait `npm run dev` (Vite injecte un script en ligne) et ne gère pas `frame-ancestors`.

## Politique

Remplacer `API_ORIGIN` par l'origine de l'API (la valeur de `VITE_API_URL` sans `/api`, ex. `https://api.exemple.mg`).

```
Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' 'sha256-M0uEAWJp8oep/EYLBACEAePL1M6nvcKC2ENTMnhEz8w='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: API_ORIGIN; font-src 'self' data:; connect-src 'self' API_ORIGIN; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

Déploiement conseillé : **d'abord en `Report-Only`** (rien n'est bloqué, le navigateur signale seulement), parcourir l'application, puis renommer l'en-tête en `Content-Security-Policy`.

Exemple nginx :

```
add_header Content-Security-Policy-Report-Only "default-src 'self'; script-src 'self' 'sha256-M0uEAWJp8oep/EYLBACEAePL1M6nvcKC2ENTMnhEz8w='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.exemple.mg; font-src 'self' data:; connect-src 'self' https://api.exemple.mg; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
```

## Pourquoi chaque directive

| Directive | Raison |
|---|---|
| `script-src 'self' 'sha256-…'` | Le bundle vient de `/assets/`. Le seul script en ligne est l'anti-flash du thème (`index.html`), autorisé par son empreinte. Pas de `'unsafe-eval'`. |
| `style-src 'self' 'unsafe-inline'` | Les composants posent des attributs `style` (délais d'animation, Radix, sonner). Les retirer demanderait un audit séparé. |
| `img-src … data: blob: API_ORIGIN` | Photos produit servies par l'API (`/media/`), aperçus d'upload en `blob:`. |
| `font-src 'self' data:` | La police Plus Jakarta Sans est servie en `/assets/*.woff2`, mais une variante est **intégrée au CSS en `data:`**. |
| `connect-src 'self' API_ORIGIN` | Appels `axios` et `fetch` vers l'API ; l'anglais et le lecteur Excel sont des fichiers `'self'` chargés à la demande. |
| `object-src 'none'`, `base-uri`, `form-action`, `frame-ancestors 'none'` | Fermetures standard ; l'application n'a besoin d'aucun `<object>`, `<base>`, ni iframe. |

## L'empreinte du script anti-flash

- **Elle est calculée sur le texte du script avec des fins de ligne LF**, car le navigateur normalise CRLF en LF avant de calculer. `index.html` est en CRLF dans le dépôt : l'empreinte brute (`sha256-ATT17thc…`, valeur de l'ancienne note de recette) était **fausse**.
- Valeur actuelle : `sha256-M0uEAWJp8oep/EYLBACEAePL1M6nvcKC2ENTMnhEz8w=`.
- À recalculer dès que le script de `index.html` change (depuis `frontend/`, après `npm run build`) :

```
node -e "const h=require('fs').readFileSync('dist/index.html','utf8');const m=h.match(/<script>([\s\S]*?)<\/script>/);console.log('sha256-'+require('crypto').createHash('sha256').update(m[1].replace(/\r\n/g,'\n')).digest('base64'))"
```

## Ce qui a été vérifié

Test en mode **bloquant** (`Content-Security-Policy`), `dist` servi par `vite preview` avec cet en-tête, API sur la copie de la base, Chrome piloté par Playwright, connecté en administrateur :

- parcours de 15 pages (tableau de bord, produits, stock, prévisions, achats, ventes, analyse, fournisseurs, rapports, données, modèles, paramètres, profil, notifications, comptes), le chat (réponse avec tableau), passage en anglais (chargement à la demande), gestion de produit ;
- **une seule violation signalée : `script-src` bloque `eval`.** Elle vient de la détection de capacité de Zod (`try { Function("") } catch { … }`) : l'erreur est attrapée et Zod passe en mode sans compilation. Inoffensif, **n'impose pas `'unsafe-eval'`**. En `Report-Only`, ce rapport apparaîtra une fois par chargement : à ignorer ;
- aucune erreur JavaScript, le script anti-flash s'exécute.

Vérifié ensuite, toujours en mode bloquant : photo produit servie par l'API (chargée), téléchargement d'un PDF (`%PDF-1`) et d'un CSV (une seule BOM), graphiques de Prévisions, Analyse et du tableau de bord rendus avec données, chat (précision de produit, tableau défilant au clavier). Aucune autre violation que le `eval` de Zod.

Contrôle croisé **Chromium, Firefox et WebKit** (CSP bloquante, 1440 px clair en français et 390 px sombre en anglais, 11 pages, chat avec tableau et précision de produit) : aucun débordement horizontal, aucun contrôle sans nom, un seul `h1` par page, thème et police Plus Jakarta Sans corrects. Seule violation, dans les trois : le `eval` de Zod (Firefox l'affiche en plus comme erreur JavaScript dans sa console, sans effet).

Aperçu d'un import Excel de fournisseurs (lecteur `xlsx` chargé à la demande) : fonctionne sous CSP bloquante dans Chromium, Firefox et WebKit.

## Ce qui n'a pas été vérifié

- Un vrai serveur de production, un vrai domaine HTTPS et une vraie origine d'API (le test utilisait `localhost`).
- L'**enregistrement** d'un import Excel (seul l'aperçu a été testé, sans rien écrire) ; les PDF de l'historique s'ouvrent sur l'origine de l'API (hors de cette politique).
- Safari réel (iPhone, macOS) : WebKit de Playwright et Firefox ont été vérifiés (voir plus bas), pas Safari lui-même.
- Si un proxy ou une extension ajoute déjà un en-tête CSP, les deux s'appliquent (le plus strict l'emporte).
