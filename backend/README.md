# Backend PrediStock

API Django REST. La logique métier appartient aux applications `accounts`, `catalogue`, `commandes`, `stock`, `forecasting`, `notifications`, `dataimport` (import complet de données). `core` conserve les contrats transversaux et le suivi des traitements ; `reports` expose les exports PDF/CSV et l'historique des rapports.

**Règle de couche :** `core` est la base technique (viewset générique, enveloppe de réponse, authentification, limitation de débit, suivi des traitements, constructeur PDF, `is_administrator`) et n'importe aucune application métier. Les applications métier peuvent importer `core`, jamais l'inverse ; `core/test_layering.py` fait échouer la suite si un module de `core` importe une application métier, y compris dans une fonction. Les liens dans l'autre sens passent par des enregistrements faits au démarrage (`AppConfig.ready()`), décrits plus bas.

**Sens des dépendances entre applications :** `accounts` et `catalogue` ne dépendent d'aucune autre application métier ; `notifications` dépend de `accounts` ; `stock` dépend de `accounts`, `catalogue` et `notifications` ; `commandes`, `forecasting` et `reports` dépendent de `stock` (et de `catalogue`/`accounts`) ; `dataimport` s'appuie sur toutes les précédentes sauf `reports`. Quand une application de base doit réagir à un événement d'une application située au-dessus, elle émet un signal que l'autre écoute : `accounts.signals.account_created_by_admin` (écouté par `notifications/receivers.py`) et `catalogue.signals.product_created` (écouté par `stock/receivers.py`). Les vues du catalogue qui manipulent le stock (`produits-dv`, `revenues`) sont dans `stock/catalogue_views.py` mais restent servies sous `/api/catalogue/`. `core/test_layering.py` (`ALLOWED_DEPENDENCIES`) fait échouer la suite en cas d'import interdit.

## Démarrage rapide

Le backend n'a pas de `npm run dev` : on le lance avec **`manage.py runserver`**, en utilisant le Python de `venv-django`. Depuis `PrediStock\backend`, **sans activer l'environnement** :

```powershell
.\venv-django\Scripts\python.exe manage.py runserver
```

L'API écoute alors sur `http://localhost:8000` (contrôle : `http://localhost:8000/api/accounts/csrf/` renvoie du JSON). Pour travailler sur l'application complète, trois terminaux :

| Terminal | Dossier | Commande | Rôle |
|---|---|---|---|
| 1 | `backend` | `.\venv-django\Scripts\python.exe manage.py runserver` | API (équivalent de `npm run dev`) |
| 2 | `frontend` | `npm run dev` | Interface sur `http://localhost:5173` |
| 3 | `backend` | `.\venv-django\Scripts\python.exe manage.py qcluster` | Worker : imports, OCR, prévisions |

Sans le terminal 3, les imports, l'OCR et les prévisions restent en attente. Les sauvegardes et le chat n'en ont pas besoin. Ouvrez l'interface avec `localhost` (pas `127.0.0.1`) : c'est l'origine autorisée par défaut (`CORS_ALLOWED_ORIGINS`).

**Première installation seulement** (environnement, dépendances, `.env`, migrations, premier compte) : voir [Démarrer le backend en local](#démarrer-le-backend-en-local-windows) plus bas.

| Symptôme | Cause probable |
|---|---|
| `ModuleNotFoundError: No module named 'django'` | Mauvais Python : utilisez `.\venv-django\Scripts\python.exe` |
| `no such table …` | Migrations à appliquer : `manage.py migrate` |
| Connexion impossible depuis l'interface, erreur CSRF ou CORS | Les quatre réglages HTTP de `.env` (voir étape 3), ou interface ouverte sur un autre nom d'hôte que `localhost` |
| `Error: That port is already in use.` | Un autre `runserver` tourne déjà : fermez-le, ou `manage.py runserver 8001` (et ajustez `VITE_API_URL`) |

## Démarrer le backend en local (Windows)

Le backend s’exécute **toujours dans l’environnement virtuel `venv-django`** (Python 3.12). Ne lancez pas `manage.py` avec le Python du système.

**Prérequis :** Python 3.12 (lanceur `py`) et PowerShell. Toutes les commandes se lancent depuis le dossier `PrediStock\backend`.

### 1. Préparation de l’environnement

```powershell
# Accéder au dossier backend
cd PrediStock\backend

# Première fois seulement : créer l'environnement virtuel
python -m venv venv-django

# Activer l'environnement (à refaire dans chaque nouveau terminal)
.\venv-django\Scripts\Activate.ps1
```

Si PowerShell refuse d’exécuter le script d’activation, autorisez les scripts pour cette session uniquement, puis réactivez :

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\venv-django\Scripts\Activate.ps1
```

L’invite doit commencer par `(venv-django)`. Pour le contrôler : `python -c "import sys; print(sys.prefix)"` doit afficher le chemin de `venv-django`. Sans activation, vous pouvez préfixer chaque commande par `.\venv-django\Scripts\python.exe` (par exemple `.\venv-django\Scripts\python.exe manage.py runserver`).

### 2. Installation des dépendances

Environnement activé :

```powershell
python -m pip install -r requirements.lock
```

### 3. Configuration de la base de données

Si `.env` n’existe pas, copiez `.env.example` en `.env`. Pour le développement **en HTTP local uniquement**, vérifiez ces quatre valeurs dans `.env`, sans écraser le reste :

```dotenv
DEBUG=True
SESSION_COOKIE_SECURE=False
CSRF_COOKIE_SECURE=False
SECURE_SSL_REDIRECT=False
```

Appliquez les migrations à la première installation et après une mise à jour qui en ajoute, puis créez un compte administrateur :

```powershell
# Appliquer les migrations
python manage.py migrate

# Créer un compte administrateur Django
python manage.py createsuperuser
```

`createsuperuser` attribue le rôle applicatif `Utilisateur` par défaut. Les écrans d’administration de l’interface (page « Comptes », tableau de bord administrateur) exigent le rôle `Administrateur` : après la création, remplacez l’adresse par la vôtre.

```powershell
python manage.py shell -c "from apps.accounts.models import User; User.objects.filter(email='votre@email.com').update(role='Administrateur')"
```

#### Premier administrateur par le portail `/4dm1n` (alternative)

Le frontend propose une page cachée, `/4dm1n`, sans lien dans l’interface. Elle permet de créer **le premier** administrateur applicatif (rôle `Administrateur`, sans droits Django `is_staff`/`is_superuser`), puis de s’y connecter.

1. Dans `.env`, définissez une clé longue et aléatoire, puis redémarrez Django :

   ```powershell
   # Générer une clé
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

   ```ini
   ADMIN_SETUP_KEY=collez-la-cle-generee-ici
   # Facultatif : actif par défaut quand DEBUG=True, coupé sinon
   ADMIN_PORTAL_ENABLED=True
   ```

2. Ouvrez `http://localhost:5173/4dm1n`, onglet « Créer un compte administrateur » : prénom, nom, e-mail, mot de passe (12 caractères minimum) et la clé.
3. Connectez-vous sur le même écran : vous arrivez sur le tableau de bord administrateur.

Dès qu’un administrateur actif existe, la création par le portail est **verrouillée** (réponse 409, même avec la bonne clé) : les comptes suivants se créent depuis l’écran « Comptes ». Elle ne se rouvre que si tous les administrateurs sont désactivés. Videz ensuite `ADMIN_SETUP_KEY` : sans clé, la route de création répond 404.

Règles du portail : `ADMIN_PORTAL_ENABLED=False` coupe toutes ses routes (404) ; la clé n’est lue que côté serveur (jamais dans une variable `VITE_*`) et comparée en temps constant ; 5 tentatives de création par heure et par adresse IP (quota `admin_setup`), mauvaises clés comprises ; la connexion n’accepte que les administrateurs et renvoie la même erreur générique pour un compte inconnu, un mauvais mot de passe ou un compte non administrateur. Les créations et les clés invalides sont journalisées en WARNING (logger `predistock.security`, adresse IP et e-mail, jamais la clé ni le mot de passe).

### 4. Exécution

```powershell
python manage.py runserver
```

L’API écoute sur `http://localhost:8000`. Pour vérifier qu’elle répond sans vous connecter, ouvrez `http://localhost:8000/api/accounts/csrf/` : cette route renvoie du JSON. Utilisez **HTTP**, pas HTTPS.

### Traitements en arrière-plan

Pour les imports (dont l'import complet depuis l'application), l’OCR ou les prévisions, laissez le serveur tourner et lancez le worker dans un second terminal, depuis le même dossier, après avoir activé l’environnement dans ce terminal (`.\venv-django\Scripts\Activate.ps1`) :

```powershell
python manage.py qcluster
```

**Arrêt :** `Ctrl+C`. Les traitements en cours se terminent d’abord (un import complet peut prendre une demi-minute). Sous Windows, ceci vient de la commande du projet (`apps/core/management/commands/qcluster.py`) : celle de Django Q ne s’arrête pas avec `Ctrl+C`.

Redis n’est pas nécessaire : Django Q2 utilise la base. Une clé OCR n’est pas requise pour démarrer le serveur.

Ne publiez pas `.env`, les médias ni la base. Les réglages HTTP ci-dessus ne doivent pas être utilisés en production ; une vraie clé `DJANGO_SECRET_KEY` est obligatoire avec `DEBUG=False`.

## Sauvegarde hors du PC (coupure, panne)

La base est en mode WAL avec `synchronous=FULL` : une opération validée survit à une coupure de courant. Pour survivre à la perte du PC, PrediStock copie la base et `media/` dans un dossier synchronisé avec le cloud.

**Aucun réglage n'est nécessaire.** Dès que le serveur démarre (`runserver`, ou tout serveur WSGI/ASGI), il sauvegarde lui-même, 30 secondes après le démarrage puis toutes les 5 minutes ; `qcluster` n'est pas nécessaire pour cela. Destination, dans cet ordre :

1. `PREDISTOCK_BACKUP_DIR` dans `.env`, s'il est défini (un autre dossier synchronisé, Google Drive par exemple). `PREDISTOCK_BACKUP_DIR=off` coupe les sauvegardes.
2. Sinon le dossier OneDrive de la session Windows : `<OneDrive>\PrediStock-sauvegardes`, détecté automatiquement. Gardez OneDrive lancé pour que les archives partent hors du PC.
3. Sinon `backend/sauvegardes/` : copie locale seulement (elle ne protège pas d'une panne du PC) ; **Paramètres › Sauvegardes** le signale.

Facultatif : `PREDISTOCK_BACKUP_INTERVAL_MINUTES` (5 par défaut) et `PREDISTOCK_BACKUP_KEEP_DAYS` (30 par défaut). Avec plusieurs processus serveur, une sauvegarde faite par l'un n'est pas refaite par les autres.

Toutes les 5 minutes, une archive `predistock-AAAAMMJJ-HHMMSS.zip` (base contrôlée par `integrity_check`, médias, manifeste) est écrite sous un nom temporaire puis renommée, seulement si les données ont changé. Rotation : tout sur 24 h, puis une archive par jour pendant 30 jours ; les archives `-avant-import` (créées avant un import « effacer ») ne sont jamais supprimées. L'administrateur voit l'état dans **Paramètres › Sauvegardes**, peut lancer une sauvegarde immédiate et reçoit une notification si les sauvegardes automatiques échouent.

- `manage.py sauvegarder` : sauvegarde immédiate.
- `manage.py restaurer` : liste les archives disponibles.
- `manage.py restaurer <archive.zip> --confirm RESTAURER` : remplace la base et les médias. Arrêter `runserver` et `qcluster` avant. L'état précédent est conservé à côté (`db.sqlite3.avant-restauration-*`, `media.avant-restauration-*`).

Sur un nouveau PC : installer le projet comme ci-dessus, recréer `.env` (gardez-en une copie à part : il contient les secrets et n'est **pas** dans les sauvegardes), restaurer la dernière archive, puis lancer `migrate`, `runserver` et `qcluster`.

## Import complet de données

Un classeur Excel au format PrediStock remplit toute la base : soit en **effaçant** les données métier (les comptes, les paramètres, la configuration IA et les journaux d'audit sont conservés ; une sauvegarde est créée avant), soit en **ajoutant** seulement (doublons ignorés). En cas d'erreur, rien n'est écrit. Ce n'est pas l'import de la page « Données », qui reste inchangé.

```powershell
.\venv-django\Scripts\python.exe manage.py preparer_donnees_test                     # comptes cités par le jeu de test
.\venv-django\Scripts\python.exe manage.py importer_donnees <classeur.xlsx> --dry-run # vérifie sans écrire
.\venv-django\Scripts\python.exe manage.py importer_donnees <classeur.xlsx>           # demande quoi faire
```

Depuis l'application : **Paramètres › Données** (administrateur, `qcluster` lancé). Le mode « effacer » y est autorisé par `FULL_IMPORT_REPLACE_ENABLED` (par défaut la valeur de `DEBUG`, donc refusé en production). Les opérations sont journalisées dans `logs/audit-import.log`. Jeu de données, options, fichiers d'essai et retour en arrière : [test-data/README.md](../test-data/README.md).

## Chat local

Le chat répond **sans clé API** : `apps/forecasting/assistant/` comprend 20 intentions (stock, ruptures, prévisions, ventes, achats, remboursements, alertes…) en français et en anglais et interroge la base en lecture seule.

- `DOCUMENT_READ_POLICY` : `shared` (défaut, achats et ventes visibles de tous) ou `owner` (chacun ne voit que les siens).
- **Recours à une IA, désactivé par défaut** : `CHAT_LLM_ENABLED=True`, avec `CHAT_LLM_PROVIDER`, `CHAT_LLM_MODEL`, `CHAT_LLM_TIMEOUT` (8 s au plus), `CHAT_LLM_DAILY_LIMIT` (20 par jour) et `CHAT_LLM_API_KEY` (sinon `OCR_GEMINI_API_KEY`). L'IA ne reçoit que la question tapée et la liste des intentions, jamais de données. Si elle est activée, le texte tapé part chez le fournisseur.
- **Questions non comprises** : écrites dans `backend/logs/chat-inconnu.log` (langue, issue de l'IA, 200 premiers caractères, sans identifiant d'utilisateur ; 1 Mo par fichier, ignoré par Git, jamais écrit pendant les tests).
- Mesure : `python manage.py evaluer_chat` (corpus `apps/forecasting/tests/chat_corpus.json`).

## IA saisie dans le site (clé, modèle, consommation)

Un administrateur peut saisir une clé API dans **Paramètres > Intelligence artificielle**, laisser le site détecter les modèles disponibles, affecter un modèle à l'**OCR** et un à l'**IA du chat**, et suivre la consommation en tokens. Le code est dans `apps/core/llm/`.

**Mise en route**
1. Générer une clé de chiffrement et la mettre dans `backend/.env` : `LLM_CONFIG_ENCRYPTION_KEY=<valeur>`.
   ```powershell
   .\venv-django\Scripts\python.exe -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```
2. Redémarrer `runserver` (et `qcluster`), puis saisir la clé dans le site. Les changements de configuration sont journalisés dans `logs/audit-ia.log`.
3. **Sauvegarder `LLM_CONFIG_ENCRYPTION_KEY` à part.** Si elle est perdue, la clé enregistrée devient illisible et il faut la ressaisir. Sans cette variable, la saisie est refusée avec un message clair.

**Comportement**
- **Fournisseurs :** liste fermée (`gemini`, `anthropic`, `mistral`, `openai`), URL codées côté serveur, aucune redirection suivie. Un seul fournisseur actif à la fois ; en changer remet à zéro le modèle, l'interrupteur du chat et la confidentialité.
- **Clé :** chiffrée (Fernet) en base, jamais renvoyée (seulement les 4 derniers caractères), jamais journalisée. Elle n'est enregistrée qu'après une détection réussie des modèles.
- **Affectations :** chaque usage (`ocr`, `chat`) a **son propre modèle**, enregistré dans `LLMConfig.assignments` (modèle, date, auteur). Un même modèle peut servir aux deux. Il doit appartenir à la liste détectée. S'il n'y en a qu'un, il est affecté d'office aux usages qu'il supporte et ne se change pas. Si un modèle disparaît après « Actualiser » (ou n'est plus reconnu comme lisant les images pour l'OCR), l'usage repasse à « non configuré » et il est signalé dans `lost_features`, sans erreur.
- **Capacité « lecture d'images » :** état `yes`, `no` ou `unknown`, avec sa source. Priorité : **API du fournisseur** (Anthropic `capabilities.image_input`, Mistral `capabilities.vision`) > **test réel** > **table locale** (`apps/core/llm/capabilities.py`, motifs de noms datés ; Gemini et OpenAI n'exposent rien). Un modèle `unknown` n'ouvre jamais l'OCR.
- **Affecter à l'OCR :** `yes` accepté ; `no` ou `unknown` refusé et **redirigé vers le chat**, avec une réponse explicite (`redirected`, `reason`, `suggestions` des modèles compatibles). Pour `unknown`, l'administrateur peut d'abord lancer le **test d'image** (`POST config/probe-vision/`) : le site génère une petite image (Pillow) avec un code aléatoire et vérifie que le modèle le relit. `GET config/` renvoie pour chaque modèle `vision: {state, source}`. Un modèle unique non confirmé se teste directement depuis la carte « Modèle » : un test réussi l'affecte aussi à l'OCR. Le résultat est mémorisé par modèle (source `probe`) et le test est compté dans la consommation sous la fonction `probe`. Il ne garantit pas la lecture de tous les documents.
- **OCR :** le site n'utilise que le modèle affecté à l'OCR. En `OCR_PROVIDER=auto`, la config du site passe d'abord, puis la cascade historique ; un choix explicite de `OCR_PROVIDER` ignore la config du site.
- **Chat :** le recours IA est actif si `CHAT_LLM_ENABLED=True` **ou** si l'interrupteur du site est activé (avec acceptation de confidentialité, enregistrée avec la date et la personne). La variable ne peut pas être coupée depuis le site.
- **Sans configuration en base :** les variables d'environnement actuelles (`OCR_*`, `CHAT_LLM_*`, `GOOGLE_API_KEY`) fonctionnent comme avant.

**Routes** (`/api/core/llm/`, administrateur, sauf `status/`)

| Route | Rôle |
| --- | --- |
| `GET config/` | État masqué : fournisseur, 4 derniers caractères, modèles, modèle choisi, interrupteur, quotas |
| `POST config/key/` | Valide la clé, détecte les modèles, enregistre (10 par heure, limite `llm_config`) |
| `DELETE config/key/` | Supprime la configuration |
| `POST config/refresh/` | Relance la détection (même limite) |
| `PUT config/assignment/` | Affecte un modèle à un usage (`model`, `feature`, `redirect_unconfirmed`) ; renvoie `result` (modèles affectés, redirection, raison, suggestions) |
| `DELETE config/assignment/<feature>/` | Désaffecte l'usage `ocr` ou `chat` (refusé s'il n'y a qu'un modèle) |
| `POST config/probe-vision/` | Test d'image d'un modèle (10 par heure, limite `llm_probe`) |
| `PUT config/chat/` | Active ou coupe l'IA du chat (`accept_privacy` requis à l'activation) |
| `GET usage/?period=7d\|30d` | Totaux, par modèle, par fonction, par jour |
| `GET status/` | Tout utilisateur connecté : `{ "configured": bool }` seulement |

**Consommation et limites de la mesure**
- Elle est comptée **par PrediStock** (requêtes, tokens envoyés et reçus, erreurs, durée), agrégée par jour, modèle et fonction, sans le contenu des questions ni des réponses. Purge au-delà de 12 mois. Aucun tarif n'est configuré : tokens seulement.
- Ce n'est **pas le solde ni le quota du compte** chez le fournisseur. Les en-têtes de quota renvoyés (Anthropic, OpenAI, Mistral) sont affichés à titre indicatif ; Gemini n'en envoie pas.
- Les appels OCR faits avec les variables d'environnement (Gemini, Mistral, Anthropic directs) ne sont **pas** comptés.
- Non vérifié avec de vraies réponses des fournisseurs : champs d'usage, en-têtes de quota et capacités d'image ont été validés sur des réponses simulées. Un nouveau modèle au nom inattendu peut être écarté ou classé « lecture d'images inconnue ». Le test d'image peut conclure « non » à tort si la requête est refusée pour une autre raison (Gemini répond 400 aussi pour une clé invalide : le test reste alors « non confirmé »). Il ne fait que rediriger vers le chat, jamais ouvrir l'OCR à tort.
- Si l'IA du site échoue en OCR `auto`, un document peut partir vers Mistral ou Anthropic si leurs clés d'environnement existent.

## Configuration OCR

Pour utiliser Gemini, définir `OCR_PROVIDER=gemini` et renseigner `OCR_GEMINI_API_KEY` dans le `.env` local. Le modèle multimodal par défaut est `gemini-3.5-flash-lite` ; `OCR_GEMINI_MODEL` permet de le remplacer par un autre modèle Gemini compatible avec les images et les réponses JSON. Redémarrer Django et `qcluster` après modification de l’environnement.

Les choix explicites `gemini`, `mistral` et `anthropic` n’envoient les images qu’au fournisseur sélectionné. `auto` conserve le comportement historique Mistral puis Anthropic, sans activer Gemini. Un PDF dont l’extraction texte réussit reste traité localement. Pour une première recette externe, n’envoyer qu’un PDF scanné fictif. Les résultats restent des propositions à confirmer dans Traitements.

## Routes et authentification

Toutes les routes applicatives commencent par `/api/`.

| Route | Contrat |
|---|---|
| `GET accounts/csrf/` | Initialise le cookie CSRF et fournit `data.csrfToken` |
| `POST accounts/login/` | Email et mot de passe, en-tête `X-CSRFToken` ; pose le cookie HttpOnly, renvoie l’utilisateur |
| `POST accounts/register/` | Inscription avec CSRF ; aucun privilège attribuable publiquement |
| `GET accounts/admin-portal/login/` | Portail administrateur : 200 si actif, 404 sinon |
| `POST accounts/admin-portal/login/` | Connexion réservée aux administrateurs, CSRF ; erreur générique 401 sinon |
| `POST accounts/admin-portal/register/` | Premier administrateur : `setup_key`, `first_name`, `last_name`, `email`, `password`, `password_confirm`, CSRF ; 409 si un administrateur actif existe |
| `POST accounts/token/` | Client non navigateur : identifiant `username` et mot de passe ; jeton DRF explicite |
| `POST accounts/logout/` | Cookie + CSRF, invalide le jeton et le cookie |
| `GET/PATCH core/settings/` | Lecture authentifiée ; modification administrateur |
| `POST core/data-import/preview/` | Administrateur ; vérifie le classeur, renvoie un jeton (15 minutes) et les deux résumés |
| `POST core/data-import/execute/` | `token`, `mode` (`replace`/`append`), `confirmation` ; réponse 202 contenant `job_id` |
| `GET core/data-import/status/` et `status/{id}/` | Import en cours ; avancement et résultat |
| `GET core/data-import/status/{id}/skipped/` | Éléments ignorés, en CSV |
| `GET core/jobs/` et `core/jobs/{id}/` | Traitements de l’utilisateur connecté |
| `POST core/jobs/{id}/retry/` | Relance d’un traitement FAILED/PARTIAL |
| `POST core/jobs/{id}/confirm/` | Confirmation explicite des propositions OCR |
| `POST forecasting/predict/` | Horizon 1–365, réponse 202 contenant `job_id` |
| `POST forecasting/execution-pipeline/run-etl/` | `data_id`, option `update`, réponse 202 |
| `POST forecasting/chat/` | `message`, au plus 10 messages de contexte, `language` facultatif (`fr`/`en`) ; réponse structurée (texte, tableau, suggestions, lien), 30 requêtes par minute |
| `GET forecasting/modeles/` | Moyennes par modèle et produit pour la dernière exécution évaluée |
| `GET forecasting/modeles/performance/` | `meanScore`, durée en secondes et `run_id` |

L’authentification accepte également `Authorization: Bearer …` et `Authorization: Token …` pour les clients explicites. Toute authentification par cookie impose CSRF sur les requêtes qui modifient des données. Les réponses web de connexion et d’inscription ne livrent pas de jeton d’authentification.

## Organisation des traitements

Django Q2 impose une limite d’exécution de 900 secondes et reprend les tâches après 960 secondes. Le suivi conserve les états dans `BackgroundJob` et signale les traitements bloqués en `RUNNING` comme échoués pour permettre une relance.

- `apps/stock/ocr/extraction.py` : lecture et interprétation du document.
- `apps/stock/ocr/providers.py` : adaptateurs des fournisseurs OCR.
- `apps/stock/ocr/matching.py` : correspondances et application des quantités validées.
- `apps/stock/ocr/workflow.py` : brouillon, contrôle d’accès et confirmation atomique.
- `apps/forecasting/chat.py` : vue du chat ; compréhension et réponses dans `apps/forecasting/assistant/` (voir « Chat local »).
- `apps/forecasting/engine.py` : variables historiques, évaluation, projections et provenance.
- `apps/forecasting/runner.py` : import avec transaction par ligne et suivi des lignes déjà réussies.
- `apps/core/jobs.py` et `operations.py` : dispatch, exécution, états persistants et API de suivi. Chaque application déclare ses types de traitement dans `AppConfig.ready()` avec `register_job_kind(kind, run, confirm=None)` : `stock` enregistre `ocr` (avec sa confirmation), `forecasting` enregistre `forecast` et `import`, `dataimport` enregistre `full_import`. Un nouveau type de traitement s'ajoute de la même façon, sans modifier `core`. Le worker `qcluster` charge ces enregistrements au démarrage ; sans eux, tout traitement échouerait avec « Type de traitement inconnu ».
- `apps/core/activity.py` : crochet du journal d'activité ; `notifications` s'y branche dans `ready()` pour créer une notification à chaque création ou modification via `GenericCRUDViewSet`.
- `apps/reports/` : `PDFGeneratorViewSet`, `GeneratedReportViewSet` et `PDFHistoriqueViewSet`, toujours servis sous `/api/core/pdf/…`, `/api/core/generated-reports/` et `/api/core/pdf-historique/`. Les modèles `PDFHistorique` et `GeneratedReport` restent dans `core`. `apps/core/pdf.py` fournit le constructeur PDF partagé.

Les historiques sans entrée ou sortie exploitable sont signalés, sans générer un score parfait sur une série artificiellement vide. Les allocations, retours et compensations annulées sont exclus de la demande d’entraînement. Les métriques sont attachées au produit, à la période et à `ForecastRun`. Les anciennes métriques sans provenance restent conservées mais ne sont pas présentées comme une nouvelle évaluation.

## Sécurité et déploiement

En développement HTTP, utiliser `DEBUG=True` et définir explicitement `SESSION_COOKIE_SECURE=False`, `CSRF_COOKIE_SECURE=False` et `SECURE_SSL_REDIRECT=False`. En production HTTPS, utiliser `DEBUG=False`, une clé secrète propre au déploiement, des hôtes et origines explicites (`CORS_ALLOWED_ORIGINS` : l'origine exacte de l'interface) et activer les trois options. Avec `DEBUG=False`, elles sont activées par défaut mais des variables d'environnement existantes peuvent les désactiver : contrôler leur valeur effective avec `.\venv-django\Scripts\python.exe manage.py check --deploy`. Si un proxy termine TLS, configurer la confiance dans les en-têtes HTTPS seulement après avoir vérifié qu'il les réécrit lui-même et que l'application ne peut pas être contactée en le contournant. HSTS reste désactivé tant que le domaine et tous ses accès HTTPS n'ont pas été vérifiés.

La connexion est limitée par adresse et par identifiant ; les inscriptions, imports, prévisions, lectures OCR et relances de traitements sont également limitées. Les limites DRF utilisent le cache Django : le cache local par défaut est propre à chaque processus et ne garantit pas une limite globale ni atomique. En production multi-processus ou multi-instance, configurer un cache partagé et un contrôle de débit adapté au proxy, vérifier les adresses client transmises et tester la limite effective. Le contrôle par identifiant peut aussi bloquer temporairement un compte légitime après des tentatives malveillantes : prévoir supervision et procédure de récupération.

Les remboursements liés à une vente ou un achat sont visibles et modifiables par leur propriétaire ou un administrateur. Les remboursements historiques sans document source identifiable et les imports sans propriétaire sont réservés aux administrateurs ; aucune donnée historique n'est supprimée. Les fichiers d'import restent soumis à la configuration du stockage et du serveur de médias : interdire l'accès public direct aux fichiers sensibles et vérifier les règles du serveur frontal avant mise en production.

Les suppressions groupées de prédictions et d'alertes sont réservées aux administrateurs et exigent un corps JSON `{"ids": [1, 2]}`. Les jetons expirent côté serveur après sept jours ; une nouvelle connexion renouvelle un jeton expiré, y compris pour les clients utilisant `/api/accounts/token/`. La vérification de disponibilité des comptes est réservée aux administrateurs ; le parcours d'inscription peut encore révéler un doublon lors de sa soumission.

Le téléchargement d'un import passe par `/api/forecasting/data-import/<id>/download/` avec les droits du propriétaire ou d'un administrateur. Les pièces jointes de recommandations sont réservées aux administrateurs et limitées aux PDF, PNG et JPEG de 10 Mo maximum. Les imports sont limités à 10 Mo ; les classeurs XLSX décompressés sont également bornés. Le serveur frontal doit bloquer l'accès direct aux répertoires `/media/data_imports/`, `/media/recommandation/donnee_appui/` et `/media/pdf_uploads/` : le blocage Django ne protège pas un serveur ou CDN qui sert directement ces fichiers. Les anciens liens directs vers ces fichiers ne fonctionnent plus lorsque la protection est en place.

L'API envoie une politique CSP en mode observation seulement, configurable via `CSP_REPORT_ONLY`. Ce mode ne bloque pas les contenus et n'établit pas à lui seul un collecteur de rapports ; configurer un point de collecte et tester la politique avant son application. Le serveur qui héberge le frontend doit lui aussi fournir sa propre CSP ; l'en-tête de l'API ne protège pas la page frontend.

## Contrats essentiels

- Les connexions web utilisent le cookie HttpOnly et une protection CSRF. Le frontend ne reçoit plus de jeton d’authentification dans le JSON de connexion. Les clients non navigateur disposent d’un endpoint de jeton distinct.
- Les imports, l’OCR et les prévisions sont des traitements persistants. Une réponse HTTP 202 signifie « accepté », et non « terminé ».
- L’OCR prépare des propositions. La confirmation explicite d’un inventaire ouvert est obligatoire ; le redressement reste une action séparée.
- Le chatbot répond à partir des données PrediStock par des requêtes prédéfinies et paramétrées. Une question non reconnue demande une clarification ; aucune réponse métier libre de fournisseur IA ne remplace une requête échouée.
- Les prévisions utilisent un historique daté, une validation chronologique et un stock projeté cumulatif. Leur score `1 / (1 + RMSE)` n’est pas un taux de précision.

L’ancien backend FastAPI a été déplacé hors du projet actif vers `../../Archives/backend-fastapi-2026-11-03/`, avec son environnement local : cette archive ne doit pas être publiée telle quelle.

## Validation et maintenance

Depuis `backend/` (les trois premières commandes sont aussi exécutées par `.github/workflows/ci.yml`) :

```powershell
.\venv-django\Scripts\python.exe manage.py check
.\venv-django\Scripts\python.exe manage.py makemigrations --check --dry-run
.\venv-django\Scripts\python.exe manage.py test apps --noinput
.\venv-django\Scripts\python.exe scripts/verify_stock_concurrency.py
```

`manage.py test apps --noinput` utilise une base de test, des médias temporaires et un réseau bloqué. Les courriels sont simulés. `scripts/verify_stock_concurrency.py` travaille sur une base temporaire distincte.

`manage.py purge_transactions` affiche seulement les volumes par défaut. L’exécution nécessite **ensemble** `--execute`, `--confirm DELETE-TRANSACTIONS` et `--backup <chemin>`. Cette commande effectue une remise à zéro complète des transactions et conserve les stocks physiques comme situation de départ. La commande réelle n’a pas été exécutée dans cette session ; seuls les tests isolés l’ont exercée.

Les migrations A01–A22 ajoutent le suivi des traitements, paramètres système, exécutions de prévision, provenance et suivi des lignes importées. La contrainte produit/date des prévisions conserve la prévision la plus récente si des doublons historiques existent. Une sauvegarde préalable de la base est conservée dans `../../Session continue/`.
