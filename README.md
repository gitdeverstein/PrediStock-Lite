# PrediStock Lite

Gestion des stocks, achats, ventes, inventaires et prévisions. Architecture active : Django REST et React/TypeScript. Mise à jour : 3 novembre 2026, correctifs A01–A22.

## Organisation

```text
PrediStock/
├── backend/
│   ├── apps/accounts/       # comptes et permissions
│   ├── apps/catalogue/      # produits, variantes, fournisseurs
│   ├── apps/commandes/      # achats, ventes et paiements
│   ├── apps/stock/          # mouvements, inventaires, OCR
│   ├── apps/forecasting/    # imports, chatbot, moteur de prévision
│   ├── apps/core/           # contrats communs et suivi des traitements
│   ├── apps/notifications/
│   ├── config/
│   └── scripts/
├── frontend/src/
│   ├── lib/api-client.ts    # configuration HTTP, cookies et CSRF
│   ├── services/            # contrats des services
│   ├── components/products/# trois panneaux Produits
│   ├── components/stock/   # quatre panneaux Stock
│   └── pages/              # navigation et orchestration des écrans
├── docs/architecture.md
└── .github/workflows/ci.yml
```

L’ancien backend FastAPI a été déplacé hors du projet actif vers `../Archives/backend-fastapi-2026-11-03/`. Ses fichiers sont conservés, y compris son environnement local ; cette archive ne doit pas être publiée telle quelle.

## Démarrage local sous Windows

Depuis `backend/` :

```powershell
.\venv-django\Scripts\python.exe manage.py migrate
.\venv-django\Scripts\python.exe manage.py runserver
```

Dans un second terminal, toujours depuis `backend/` :

```powershell
.\venv-django\Scripts\python.exe manage.py qcluster
```

Le processus `qcluster` est nécessaire aux imports, à l’OCR et aux prévisions. Une demande reçue reste en attente tant qu’aucun worker ne la traite. Le bouton **Traitements** suit les états et permet de vérifier les quantités OCR avant toute application.

Depuis `frontend/` :

```powershell
npm ci
npm run dev
```

Configurer `VITE_API_URL` avec l’origine du serveur, par exemple `http://localhost:8000`, ou avec son suffixe `/api`. Le client central n’ajoute ce suffixe qu’une fois. Configurer `CORS_ALLOWED_ORIGINS` côté serveur pour l’origine exacte de l’interface. Utiliser le même nom d’hôte pour les deux services locaux.

## Sécurité et déploiement

En développement HTTP, utiliser `DEBUG=True` et définir explicitement `SESSION_COOKIE_SECURE=False`, `CSRF_COOKIE_SECURE=False` et `SECURE_SSL_REDIRECT=False`. En production HTTPS, utiliser `DEBUG=False`, une clé secrète propre au déploiement, des hôtes et origines explicites et activer les trois options. Avec `DEBUG=False`, ces options sont activées par défaut mais des variables d'environnement existantes peuvent les désactiver : contrôler leur valeur effective avec `.\venv-django\Scripts\python.exe manage.py check --deploy` (depuis `backend`, toujours avec le Python du `venv-django`). Si un proxy termine TLS, configurer la confiance dans les en-têtes HTTPS seulement après avoir vérifié qu'il les réécrit lui-même et que l'application ne peut pas être contactée directement en contournant ce proxy. HSTS reste désactivé tant que le domaine et tous ses accès HTTPS n'ont pas été vérifiés.

La connexion est limitée par adresse et par identifiant ; les inscriptions, imports, prévisions, lectures OCR et relances de traitements sont également limitées. Les limites DRF utilisent le cache Django : le cache local par défaut est propre à chaque processus et ne garantit pas une limite globale ni atomique. En production multi-processus ou multi-instance, configurer un cache partagé et un contrôle de débit adapté au proxy, vérifier les adresses client transmises et tester la limite effective. Le contrôle par identifiant peut aussi bloquer temporairement un compte légitime après des tentatives malveillantes : prévoir supervision et procédure de récupération.

Les remboursements liés à une vente ou un achat sont visibles et modifiables par leur propriétaire ou un administrateur. Les remboursements historiques sans document source identifiable et les imports sans propriétaire sont réservés aux administrateurs ; aucune donnée historique n'est supprimée. Les fichiers d'import restent soumis à la configuration du stockage et du serveur de médias : interdire l'accès public direct aux fichiers sensibles, y compris sous `/media/data_imports/`, et vérifier les règles du serveur frontal avant mise en production.

Les suppressions groupées de prédictions et d'alertes sont réservées aux administrateurs et exigent un corps JSON `{"ids": [1, 2]}`. Les jetons expirent côté serveur après sept jours ; une nouvelle connexion renouvelle un jeton expiré, y compris pour les clients utilisant `/api/accounts/token/`. La vérification de disponibilité des comptes est réservée aux administrateurs ; le parcours d'inscription peut encore révéler un doublon lors de sa soumission.

Le téléchargement d'un import passe par `/api/forecasting/data-import/<id>/download/` avec les droits du propriétaire ou d'un administrateur. Les pièces jointes de recommandations sont réservées aux administrateurs et limitées aux PDF, PNG et JPEG de 10 Mo maximum. Les imports sont limités à 10 Mo ; les classeurs XLSX décompressés sont également bornés. Le serveur frontal doit bloquer l'accès direct aux répertoires `/media/data_imports/`, `/media/recommandation/donnee_appui/` et `/media/pdf_uploads/` : le blocage Django ne protège pas un serveur ou CDN qui sert directement ces fichiers. Les anciens liens directs vers ces fichiers ne fonctionnent plus lorsque la protection est en place.

L'API envoie une politique CSP en mode observation seulement, configurable via `CSP_REPORT_ONLY`. Ce mode ne bloque pas les contenus et n'établit pas à lui seul un collecteur de rapports ; configurer un point de collecte et tester la politique avant son application. Le serveur qui héberge le frontend doit lui aussi fournir sa propre CSP, adaptée aux origines nécessaires ; l'en-tête de l'API ne protège pas la page frontend.

## Vérifications

Depuis `backend/` :

```powershell
.\venv-django\Scripts\python.exe manage.py check
.\venv-django\Scripts\python.exe manage.py makemigrations --check --dry-run
.\venv-django\Scripts\python.exe manage.py test apps --noinput
.\venv-django\Scripts\python.exe scripts/verify_stock_concurrency.py
```

Depuis `frontend/` : `npm run validate` contrôle les deux configurations TypeScript, exécute les tests de contrats HTTP et construit l’application. Le workflow CI reproduit les vérifications principales ; il n’a pas été exécuté sur une plateforme distante dans cette session.

## Contrats essentiels

- Les connexions web utilisent le cookie HttpOnly et une protection CSRF. Le frontend ne reçoit plus de jeton d’authentification dans le JSON de connexion. Les clients non navigateur disposent d’un endpoint de jeton distinct.
- Le client Axios conserve `AxiosResponse` et désencapsule uniquement son champ `data`. Les anciens consommateurs de `Response` utilisent explicitement `apiFetch`, sans modifier `window.fetch`.
- Les imports, l’OCR et les prévisions sont des traitements persistants. Une réponse HTTP 202 signifie « accepté », et non « terminé ».
- L’OCR prépare des propositions. La confirmation explicite d’un inventaire ouvert est obligatoire ; le redressement reste une action séparée.
- Le chatbot répond à partir des données PrediStock par des requêtes prédéfinies et paramétrées. Une question non reconnue demande une clarification ; aucune réponse métier libre de fournisseur IA ne remplace une requête échouée.
- Les prévisions utilisent un historique daté, une validation chronologique et un stock projeté cumulatif. Leur score `1 / (1 + RMSE)` n’est pas un taux de précision.

Détails : [architecture](docs/architecture.md), [backend](backend/README.md), [frontend](frontend/README.md). Le checkpoint et les preuves sont dans `../Session continue/`.
