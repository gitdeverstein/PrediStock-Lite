# PrediStock Lite

Application de gestion de stock : produits et fournisseurs, achats et ventes, inventaires (avec lecture OCR),
prévisions de rupture, rapports et assistant conversationnel. API **Django REST**, interface **React / TypeScript**.

## Structure

```text
PrediStock/
├── backend/     # API, base SQLite, traitements en arrière-plan
├── frontend/    # interface web (Vite)
├── test-data/   # jeu de données fictif et fichiers d'essai
├── docs/        # architecture, audits et recettes
└── .github/     # intégration continue
```

## Démarrage (Windows, PowerShell)

**Prérequis :** Python 3.12 et Node.js 22.13 ou plus récent (la version 23 n’est pas prise en charge).

### 1. Première installation

```powershell
cd backend
py -3.12 -m venv venv-django
.\venv-django\Scripts\python.exe -m pip install -r requirements.lock
Copy-Item .env.example .env        # seulement si .env n'existe pas
```

Dans `.env`, pour un usage local en HTTP : `DEBUG=True`, `SESSION_COOKIE_SECURE=False`,
`CSRF_COOKIE_SECURE=False` et `SECURE_SSL_REDIRECT=False`. Puis :

```powershell
.\venv-django\Scripts\python.exe manage.py migrate
cd ..\frontend
npm ci
```

Créez ensuite le premier administrateur : voir [backend/README.md](backend/README.md#démarrer-le-backend-en-local-windows).

### 2. Lancement : trois terminaux

| Terminal | Dossier | Commande | Rôle |
| --- | --- | --- | --- |
| 1 | `backend` | `.\venv-django\Scripts\python.exe manage.py runserver` | API |
| 2 | `backend` | `.\venv-django\Scripts\python.exe manage.py qcluster` | Traitements : imports, OCR, prévisions |
| 3 | `frontend` | `npm run dev` | Interface |

Ouvrez `http://localhost:5173` (avec `localhost`, pas `127.0.0.1`).

Après une mise à jour du code : `manage.py migrate`, puis redémarrez `runserver` et `qcluster`.

### 3. Données de test (facultatif)

Un jeu complet et fictif s'importe depuis **Paramètres → Données** ou en ligne de commande :
voir [test-data/README.md](test-data/README.md). Utilisez une copie de la base ou une base neuve.

## Documentation

- [backend/README.md](backend/README.md) : configuration, sécurité, déploiement, sauvegardes, IA, routes
- [frontend/README.md](frontend/README.md) : configuration, appels à l'API, vérifications
- [docs/architecture.md](docs/architecture.md) : responsabilités des modules
