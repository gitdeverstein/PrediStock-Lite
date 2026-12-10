# Architecture après A01–A22 — 3 novembre 2026

## Limites des modules

| Responsabilité | Emplacement actif | Interface |
|---|---|---|
| Identité et privilèges | `backend/apps/accounts` | Permissions serveur et profil limité |
| Catalogue et variantes | `backend/apps/catalogue` | API de produits, fournisseurs et catégories |
| Stocks et inventaires | `backend/apps/stock` | Mouvements atomiques, compensations uniques, inventaire ouvert |
| Documents d’inventaire | `backend/apps/stock/ocr` | Extraction → proposition → confirmation → redressement séparé |
| Imports | `backend/apps/forecasting/runner.py` | Validation typée, transaction par ligne, reprise sans répéter les succès |
| Prévisions | `backend/apps/forecasting/engine.py` | Historique daté → validation chronologique → projection cumulative |
| Conversation | `backend/apps/forecasting/chat.py` | Intention bornée → requête paramétrée → résultat sourcé |
| Traitements persistants | `backend/apps/core/jobs.py`, `operations.py` | Demande 202 → file Django-Q2 → suivi propriétaire |
| Transport navigateur | `frontend/src/lib/api-client.ts` | Base unique, cookie, CSRF, contrats Axios et Response explicites |
| Affichage produits et stocks | `frontend/src/components/products`, `stock` | Sept panneaux ; orchestration dans les pages |

`forecasting/views.py` et les exports OCR de `core/utils.py` restent de petites façades de compatibilité pour les routes et intégrations existantes. Leurs implémentations résident dans les modules spécialisés ci-dessus. A18 est une séparation des responsabilités problématiques ; ce n’est pas une réécriture intégrale de tous les fichiers volumineux du projet.

## États observables

Un `BackgroundJob` passe de QUEUED à RUNNING puis à DONE, PARTIAL, FAILED ou NEEDS_REVIEW. Une mise en file impossible est enregistrée en échec. Un échec n’est jamais remplacé par un message de réussite. Le propriétaire peut relancer un état FAILED/PARTIAL ; une proposition OCR doit être confirmée une seule fois et sur un inventaire encore ouvert.

Django-Q2 doit fonctionner en parallèle du serveur HTTP. Les traitements longs ne maintiennent pas une requête HTTP ouverte. Le délai HTTP de 45 secondes s’applique aux échanges ; la durée d’un travail est suivie indépendamment.

## Faits et évaluations

Le chatbot exploite uniquement les requêtes métier prédéfinies et les données du serveur. Les derniers messages utilisateur aident à retrouver le produit ; les affirmations antérieures de l’assistant ne deviennent pas des faits. Une intention ambiguë conduit à une clarification, une erreur de requête à une erreur de service.

Le moteur de prévision utilise les mouvements IN/OUT non annulés, leur date métier, et des variables décalées avant la cible. Les observations du jour sont exclues de l’apprentissage. La validation est chronologique, la prédiction récursive et le stock reporté de jour en jour. Le score `1/(1+RMSE)` croît lorsque l’erreur diminue ; il ne mesure ni une probabilité ni un pourcentage d’exactitude. Les moyennes affichées portent sur les produits de la dernière exécution évaluée, avec `run_id` et nombre de produits.

Les prédictions héritées ne reçoivent pas artificiellement une provenance. Une nouvelle exécution remplace la valeur produit/date en conservant les évaluations de chaque exécution. Les fournisseurs OCR restent externes et n’ont pas été appelés lors des tests de cette correction.

## Conservation et validation

FastAPI est conservé dans `../../Archives/backend-fastapi-2026-11-03/`, hors de l’arbre actif. Les sauvegardes et le checkpoint sont dans `../../Session continue/`. Aucun dépôt Git n’était présent localement ; le workflow CI est préparé pour un futur dépôt, sans exécution distante revendiquée.

Les preuves du lot sont `tests-A01-A22.log`, `frontend-validation-A01-A22.log`, `concurrence-A01-A22.log` et `validation-migrations-A01-A22.json`. Les tests utilisent des données isolées. Les migrations locales ont été appliquées après sauvegarde ; les tables métier de comptes, catalogue, commandes et stock ont été comparées avant/après.
