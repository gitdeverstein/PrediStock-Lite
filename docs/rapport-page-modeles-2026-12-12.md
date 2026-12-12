# Rapport : page « Modèles IA » (`/models`)

Date : 2026-12-12. Statut : **analyse seulement, aucun fichier du projet modifié** (ce rapport est le seul fichier créé). En attente de validation avant toute exécution.

## 0. Méthode et limites

- **Environnement.** Copies de `backend/db.sqlite3` (le vrai fichier n'est pas touché, `backend/.env` n'est ni lu ni affiché). Backend `runserver` sur le port **8100**, worker `qcluster` sur la copie, frontend en **`vite` (mode `npm run dev`) sur le port 5180**. Les ports 8000 et 5173 étaient déjà occupés par vos propres serveurs, que je n'ai pas utilisés.
- **Navigateur.** Chromium piloté par Playwright. Comptes : un administrateur et un utilisateur simple (`Utilisateur`) de la copie. Chaque état a été visité à 1440 px, et à 390 px pour les états normal, vide et extrême.
- **États observés.**

| État | Observé | Comment |
|---|---|---|
| Chargement initial | oui | réponses retardées de 2,5 s |
| Aucun modèle | oui | copie sans exécution ni mouvement |
| Données normales | oui | 4 modèles, 1 exécution |
| Erreur | oui | réponse 500 puis coupure réseau (réponses interceptées) |
| Entraînement en cours | oui | vrai job via `qcluster` |
| Entraînement **partiel** | oui | 25 produits sur 30 (5 sans historique) |
| Entraînement **réussi** (`DONE`) | oui | après désactivation, sur une copie, des produits sans historique |
| Entraînement **échoué** | oui | copie sans mouvements de stock |
| Valeurs extrêmes | oui | 15 modèles, nom de 120 caractères, scores de 0,0001 à 0,98, MAPE 480 %, MAE 8 256 |

- **Limites.** Les données de démonstration sont minuscules : les 4 algorithmes y obtiennent des métriques identiques (MAE 0,0107, score 0,9763). Je n'ai pas pu juger la différence entre algorithmes sur de vraies données. Lecteur d'écran réel, Safari et tactile réel : non testés. Le cas « worker `qcluster` arrêté » n'a pas été exécuté (déduit du code).
- **Légende de la colonne « Preuve ».** **[vu]** = observé dans le navigateur ou dans une réponse API. **[code]** = déduit de la lecture du code. **[calcul]** = déduit d'un calcul. Une préférence sans preuve est marquée **[avis]**.

## 1. Synthèse

- **Verdict : améliorer d'abord (corrections ciblées), puis refondre la hiérarchie de la page.** La page est propre, accessible et légère, mais elle ne répond pas à la question d'un gestionnaire (« mes prévisions sont-elles fiables, que dois-je faire ? ») et elle affiche plusieurs chiffres trompeurs.
- **Trois problèmes principaux :**
  1. **Un entraînement partiel est présenté comme une erreur** (« Une erreur est survenue. ») et la page n'est pas rechargée, alors que 25 produits sur 30 ont été évalués. C'est le cas dès qu'un produit n'a pas d'historique.
  2. **Les chiffres sont trompeurs ou sans interprétation :** le score `1/(1+RMSE)` dépend de l'unité du produit, ses seuils rouge/orange/vert (0,9 / 0,8) n'ont pas de sens métier, et les erreurs de chargement s'affichent comme « 0 » et « Aucun modèle disponible ».
  3. **« Modèles actifs » n'existe pas :** ce sont 4 algorithmes testés sur chaque produit. L'algorithme réellement retenu par produit (donnée déjà en base) n'est jamais montré.
- **Trois gains rapides :** (a) message et rechargement corrects après un entraînement partiel ; (b) état d'erreur avec « Réessayer » et séparation chargement / entraînement ; (c) libellés honnêtes et explication des métriques.

## 2. Tableau des recommandations

Effort : S (< 0,5 j), M (0,5 à 2 j), L (> 2 j). Priorité : P1 (à faire d'abord), P2, P3.

| # | Zone | Constat (preuve) | Catégorie | Recommandation | Impact utilisateur | Effort | Risque | Priorité |
|---|---|---|---|---|---|---|---|---|
| 1 | Entraînement | **[vu]** Sur la copie, l'exécution est `PARTIAL` (25/30 produits, 750 prédictions) : le message affiché est « Erreur — Une erreur est survenue. » et la table n'est pas rechargée. **[code]** `waitForJob` lève une `Error` pour `PARTIAL`, et le `catch` de `AIModels.tsx` ne lit que `error.response`, donc retombe sur le message générique. | bug | Distinguer 3 issues : réussi, **partiel** (recharger quand même, message « 25 produits sur 30 évalués, 5 sans historique »), échoué (cause réelle du job). Ne pas changer `waitForJob` (partagé avec d'autres pages) : adapter la page. | Élevé : l'utilisateur croit que rien n'a marché | S | Faible | **P1** |
| 2 | Chargement / erreur | **[vu]** Avec une réponse 500 ou une coupure réseau : indicateurs « 0 » et « — », tableau « Aucun modèle disponible ». Seul un toast global (« Service temporairement indisponible ») le signale, sans bouton « Réessayer », sans `role="alert"` dans la page. **[code]** l'erreur est seulement envoyée à `console.error`. | données trompeuses | Trois états distincts : chargement, erreur (avec `role="alert"` et « Réessayer »), vide (avec explication et bouton d'entraînement). | Élevé : une panne ressemble à « pas de modèles » | S | Faible | **P1** |
| 3 | Chargement initial | **[vu]** Pendant le chargement du premier affichage, le bouton affiche « Entraînement… » (désactivé) et les indicateurs « 0 ». **[code]** un seul `loading` sert au chargement et à l'entraînement. | bug | Séparer `loading` et `training`. Pendant le chargement : squelettes ou « — », bouton normal. | Moyen : l'utilisateur croit qu'un entraînement tourne | S | Faible | **P1** |
| 4 | Pendant l'entraînement | **[vu]** Le tableau est remplacé par « Chargement des modèles… » alors que les 4 indicateurs gardent leurs anciennes valeurs sans indication. Aucune progression sur la page : seul un toast Sonner « En attente de traitement… » (`aria-live` poli). **[code]** `Job.progress` existe côté API mais n'est pas exploité. | UX / compréhension | Garder le tableau visible (atténué) avec une bande « Entraînement en cours… » (`aria-live`, `aria-busy`), barre de progression issue de `job.progress`, durée écoulée. | Moyen | M | Faible | P2 |
| 5 | Score et seuils | **[calcul]** `score = 1/(1+RMSE)` ([engine.py:41](../backend/apps/forecasting/engine.py#L41)) est exprimé en unités du produit : 0,9 ⇔ RMSE ≤ 0,11 unité/jour, 0,8 ⇔ RMSE ≤ 0,25. Toute erreur moyenne supérieure à 0,25 unité par jour est « rouge » (`scoreTone`), quel que soit le volume vendu. **[vu]** ARIMA, erreur MAE 0,42 → score 0,6579 en rouge. Le score n'est pas comparable entre produits (un produit à 200 ventes/jour sera toujours rouge). | données trompeuses | Remplacer la couleur du score par un indicateur **relatif** : erreur en % du volume (WAPE) ou gain par rapport à une prévision naïve. À défaut, retirer la couleur et l'expliquer. Voir §5, options A et B. | Élevé | M à L (backend) | Moyen (nouvelle définition de « fiable » à valider avec le métier) | **P1** |
| 6 | MAPE | **[code]** Moyenne des MAPE par produit, jours à demande nulle exclus (`valid = y > 0`) : sur un produit lent, un seul jour de vente rend le MAPE énorme. **[vu]** MAPE 480,55 % dans le jeu extrême. | données trompeuses | Remplacer par WAPE (somme des erreurs / somme des ventes), plus stable ; garder le MAPE en détail technique. | Moyen | M (backend) | Faible | P2 |
| 7 | « Modèles actifs » | **[vu]** « 4 » ; **[code]** nombre d'algorithmes distincts testés (`nom_modele`), pas des modèles « actifs » ; `status` est codé en dur à `'active'`, `type` à `'ML'`, `predictions` à `[]` dans l'API. Le moteur choisit **par produit** le meilleur algorithme (`modele_utilise`, ici RegressionLineaire pour les 25 produits) et cette information n'apparaît pas. | données trompeuses | Renommer « Algorithmes comparés » ; supprimer la colonne « Statut » ; ajouter « Algorithme retenu » avec sa répartition par produit (donnée déjà dans `Prediction.modele_utilise`). | Élevé : on voit 4 « actifs » alors qu'un seul sert | S (libellé) + M (répartition) | Faible | **P1** |
| 8 | « Meilleur score » / « Plus stable » | **[vu]** Les 4 algorithmes à égalité parfaite : la page affiche « LightGBM » dans les deux blocs (premier de la liste, ordre alphabétique). **[code]** « Plus stable (RMSE le plus bas) » : un RMSE bas mesure la précision, pas la stabilité ; et comme `score = 1/(1+RMSE)`, les deux critères désignent presque toujours le même modèle. | doublon / inutile | Fusionner en un seul « Le plus précis », gérer les égalités (« ex æquo »), trier le tableau par score décroissant. | Faible à moyen | S | Faible | P2 |
| 9 | « Produits évalués » | **[vu]** Dans le jeu extrême : « 5 » alors que 4 algorithmes sur 5 ont 25 produits ; **[code]** `models[0].productCount`, soit le premier algorithme dans l'ordre alphabétique. Aucun rapport avec les 30 produits actifs. | données trompeuses | Lire `ForecastRun.product_count` (déjà en base) et afficher « 25 / 30 produits évalués ». | Moyen | S | Faible | P2 |
| 10 | Produits en échec | **[vu]** 5 produits sans historique (`Aucun historique … sur les 180 derniers jours`) : invisibles sur la page. **[code]** `ForecastRun.errors` les stocke mais aucun endpoint ne les expose. | fonctionnalité manquante | Exposer `products_total`, `products_failed` et la liste (nom, motif) ; afficher « 5 produits sans prévision » avec lien vers la liste. | Élevé : ces produits n'ont aucune prévision | M (backend + page) | Faible | **P1** |
| 11 | Compréhension | **[vu]** Aucune explication de MAE, RMSE, MAPE ni du score, sauf « Sur une échelle de 0 à 1 ». Aucun verdict ni action. Test des 10 secondes : un gestionnaire ne peut pas dire si ses prévisions sont fiables. | UX / compréhension | Verdict en tête (« Prévisions fiables / à surveiller / peu fiables », avec la phrase « En moyenne, l'erreur est de X unités par jour, soit Y % des ventes »), glossaire dans une infobulle ou un panneau « Comprendre ces chiffres », détails techniques repliés. | Élevé | M (L avec refonte) | Moyen (seuils à valider) | **P1** |
| 12 | i18n | **[vu]** En anglais, « Aggregation » affiche « Moyenne des scores évalués ; ce score ne représente pas un taux de précision. » (texte français codé dans l'API, [job_views.py:65](../backend/apps/forecasting/job_views.py#L65) et :53). | UX / compréhension | Remplacer par une clé de traduction côté frontend ; l'API renvoie un code, pas une phrase. | Moyen | S | Faible | P2 |
| 13 | Mise en page | **[vu]** Le texte de l'agrégation est coupé au milieu des mots (« ce s / core », « un ta / ux ») sur ordinateur et mobile : la classe `break-all` du composant `Facts` s'applique à toutes les valeurs. | bug | `break-all` seulement pour l'identifiant d'exécution (`break-words` ailleurs). | Faible | S | Aucun | P2 |
| 14 | Mobile | **[vu]** À 390 px, le tableau (7 colonnes) est dans un conteneur de 356 px pour 664 px de contenu : MAPE, Score et date sont hors écran, sans indice visuel, et la bulle du chat recouvre la dernière colonne. Les pages Achats, Retours et Mouvements utilisent déjà le mode cartes (`ops-ledger-cards`). Aucun débordement de la page elle-même. | mobile | Mode cartes sur mobile : nom, pastille de score et 2 chiffres clés ; le reste en détail. | Moyen | M | Faible | P2 |
| 15 | Valeurs extrêmes | **[vu]** 15 modèles : OK. Nom de 120 caractères : retour à la ligne correct. « 480,55 % » passe sur 2 lignes (pas de `nowrap`). Le tableau est trié par ordre alphabétique (le meilleur n'est pas en tête). | UX / compréhension | `whitespace-nowrap` sur les nombres ; tri par score décroissant ; au-delà de 8 à 10 algorithmes, replier le reste. | Faible | S | Aucun | P3 |
| 16 | Accessibilité | **[vu]** Tableau avec `caption` et `th scope` : bon. Pastilles avec texte et valeur, pas seulement la couleur : bon. Aucun contrôle sans nom. **[vu]** Pendant l'entraînement, aucune zone `aria-live`/`aria-busy` dans la page (seul le toast, poli) ; l'erreur n'a pas de `role="alert"` ; le bouton n'expose pas son état occupé. | accessibilité | `aria-busy` sur le bouton et la zone, annonce de fin et d'erreur (`role="alert"`), conserver le focus sur le bouton après l'entraînement. | Moyen pour les lecteurs d'écran | S | Faible | P2 |
| 17 | Permissions et coût | **[vu]** Le compte `Utilisateur` voit le bouton et peut lancer l'entraînement. **[code]** `RunPredictionView` : `IsAuthenticated` seulement ; quota `processing` à 20 par heure et par utilisateur, **jamais affiché** : après 20 lancements, l'utilisateur reçoit une erreur sans explication. **[vu]** 18 à 22 s pour 30 produits (moteur : 4 à 9 s ; le reste est la file, le worker et l'attente de 1,5 s entre deux interrogations). **[calcul]** environ 0,16 s par produit : ~13 min pour 5 000 produits, ~27 min pour 10 000, au-delà du délai d'attente de 20 min codé dans `waitForJob`. | backend | **À signaler seulement (hors périmètre)** : décider qui peut entraîner, afficher le quota restant, prévoir un délai adapté. | Élevé à l'échelle | — | — | À trancher |
| 18 | Worker arrêté | **[code]** Sans `qcluster`, le job reste `QUEUED` : la page affiche « En attente de traitement… » jusqu'à 20 minutes sans dire pourquoi. Non testé. | UX / compréhension | Si le job reste en file au-delà d'un délai (30 s), afficher « Le worker de calcul ne répond pas » avec le lien vers le suivi des traitements. | Moyen | S | Faible | P2 |
| 19 | Historique | **[code]** Seule la dernière exécution `DONE`/`PARTIAL` est affichée. Une exécution `FAILED` est ignorée (`latest_evaluations`) : la page continue d'afficher l'ancienne comme si de rien n'était. `ForecastRun` conserve pourtant date, horizon, statut, produits et erreurs. | fonctionnalité manquante | Endpoint de liste des exécutions (10 dernières) ; afficher le statut de la **dernière tentative** ; petite courbe du score (recharts, déjà installé). | Élevé | L | Moyen | P2 |
| 20 | Dates et durée | **[code]** « Dernier entraînement » = `run.created_at` (début) ; « Durée d'entraînement » = `completed_at − created_at`. **[vu]** 8,5 s affichées alors que l'utilisateur a attendu 19 s. La période d'évaluation (`periode_evaluation`, `evaluation_start/end`, `horizon`) n'est pas affichée : on ignore sur quelle fenêtre (30 derniers jours au plus) le score est calculé. | UX / compréhension | Afficher « Calculé le … à … », « Évalué sur les 30 derniers jours (du … au …) », « Horizon 30 jours » ; renommer en « Durée de calcul ». | Moyen | M (backend + page) | Faible | P3 |
| 21 | Liens | **[code]** Aucun lien vers `/forecasting` ni vers les produits concernés. **[code]** `Forecasting.tsx:133-141,370` affiche déjà `modele_utilise` par ligne et filtre par modèle. | fonctionnalité manquante | Liens « Voir les prévisions » (filtrée par algorithme) et « Produits sans prévision ». | Moyen | S | Aucun | P2 |
| 22 | Bloc « Dernière évaluation » | **[vu]** Répète le score moyen et la durée déjà affichés en haut ; l'agrégation est une note technique ; l'identifiant d'exécution n'est utile qu'au support. | doublon / inutile | Supprimer ou fondre dans un volet « Détails techniques » replié. | Faible | S | Aucun | P2 |
| 23 | Chargement (code) | **[code]** Logique dupliquée (`fetchData` séquentiel et effet initial en `Promise.all`). **[vu]** Aucun appel en double à l'écran : 2 appels en parallèle au premier chargement, plus l'interrogation `core/jobs/` du bandeau « Traitements ». Après un entraînement, rechargement séquentiel en 2 appels. | code | Un seul hook (`useModelsOverview`) avec TanStack Query (déjà utilisé ailleurs), annulation et rechargement. | Faible | S | Faible | P3 |
| 24 | Clés des lignes | **[code]** `key={model.name}`. **Hypothèse non confirmée** : l'API regroupe par `nom_modele`, donc les noms sont uniques dans la réponse. À revoir seulement si une liste par exécution est ajoutée. | code | Utiliser `run_id + name` à ce moment-là. | Nul aujourd'hui | S | Aucun | P3 |
| 25 | Types et champs morts | **[code]** `type`, `predictions` et `status` ne servent à rien (constantes côté API). Types `Model` et `ModelPerformance` écrits dans la page. | code | Déplacer les types vers `services/`, retirer ou utiliser les champs. | Nul | S | Faible | P3 |
| 26 | Tests | **[code]** Un test backend d'agrégation ([test_architecture.py:259](../backend/apps/core/test_architecture.py#L259)) et un test de clés i18n (`pilot-pages.test.cjs`). Aucun test des états erreur, partiel ou vide. | code | Fonctions pures testables (`lib/models-overview.ts`) : issue de l'entraînement, niveau de fiabilité, tri. | — | S | Aucun | P2 |
| 27 | Thème et cohérence | **[vu]** Clair et sombre corrects (captures), mêmes composants `ops-*` et jetons `--md-*` que les autres pages. Une durée sans exécution affiche déjà « — » (correction de l'audit du 2026-12-11). | — | Rien à faire. | — | — | — | — |

## 3. Ce qui est bien et à garder

- Composants `OperationsHeading` / `OperationsMetric` / `ops-surface` / `ops-pill` et jetons `--md-*` : cohérents avec le reste de l'application, thème clair et sombre sans défaut [vu].
- Accessibilité de base : un seul `h1`, ordre des titres, tableau avec légende et `th scope`, groupe d'indicateurs nommé, aucun contrôle sans nom, pastille de score avec valeur (pas la couleur seule) [vu].
- Chargement initial parallèle, nettoyage de l'effet (`active`), réponses en moins de 60 ms à chaud [vu].
- Honnêteté de la note « ce score ne représente pas un taux de précision » : à garder, mais traduite et expliquée.
- Aucun débordement horizontal de la page à 390 px ; noms longs et 15 modèles bien gérés [vu].
- Parité fr/en des clés `aiModels.*` (vérifiée par un test) ; durée affichée « — » sans exécution.
- Suivi du traitement réel (`waitForJob` interroge l'état du job et ne se fie pas à la réponse 202) : bon principe, à conserver.

## 4. Option « corrections ciblées » (recommandée en premier)

Lots courts, chacun commité séparément, sans changement d'API (sauf lot 5, additif).

| Lot | Contenu | Fichiers | Tests |
|---|---|---|---|
| 1 | Issue d'entraînement : succès / partiel / échec, message réel, rechargement après un partiel (#1) | `pages/AIModels.tsx`, nouveau `lib/models-training.ts`, `locales/{fr,en}/translation.json` | tests purs de la fonction d'issue |
| 2 | États : chargement / erreur avec « Réessayer » / vide ; séparer `loading` et `training` ; un seul chargement (#2, #3, #23) | `pages/AIModels.tsx`, nouveau `hooks/useModelsOverview.ts`, locales | clés i18n, test du hook |
| 3 | Libellés honnêtes et explication des métriques : « Algorithmes comparés », glossaire, retrait de la colonne « Statut », agrégation traduite, `break-all` corrigé, tri par score, `nowrap` (#7 libellé, #8, #12, #13, #15, #22) | `pages/AIModels.tsx`, locales | clés i18n |
| 4 | Accessibilité de l'entraînement : `aria-busy`, annonce de fin et d'erreur (#4 partiel, #16, #18) | `pages/AIModels.tsx` | vérification clavier et lecteur |
| 5 | Backend additif : `run{product_count, products_failed, errors, horizon, evaluation window}` et répartition `modele_utilise` ; « Produits évalués » exact (#9, #10, #7 répartition) | `apps/forecasting/job_views.py`, tests backend | `python manage.py test apps` |
| 6 | Liens vers `/forecasting` et produits sans prévision (#21) ; mode cartes mobile (#14) | `pages/AIModels.tsx`, `operations.css` | `npm run validate` |

## 5. Option « refonte » (justifiée)

Les lots 1 à 6 corrigent les erreurs, mais **ne règlent pas** le problème de fond : la page est organisée autour de **métriques techniques**, alors que la décision de l'utilisateur est « puis-je me fier aux prévisions ? ». Je recommande donc une refonte de la hiérarchie **après** les lots 1 à 3, en réutilisant les mêmes composants.

### Hiérarchie proposée

1. **Verdict de fiabilité** (en haut) : niveau, phrase simple, date, bouton d'entraînement.
2. **Comparatif des algorithmes** : tableau trié par précision, algorithme retenu et nombre de produits.
3. **Produits à surveiller** : ceux sans prévision ou à erreur élevée, avec liens.
4. **Détails techniques** (replié) : MAE, RMSE, MAPE, période d'évaluation, identifiant d'exécution, historique des exécutions.

### Maquette bureau (1440 px)

```
Modèles IA                                         [ Entraîner les modèles ]
Suivez la fiabilité des prévisions.                Dernier calcul : 12 déc., 00:27

┌─ Fiabilité des prévisions ──────────────────────────────────────────────┐
│  ● À SURVEILLER                                                          │
│  En moyenne, l'erreur est de 2,4 unités par jour, soit 14 % des ventes. │
│  25 produits sur 30 évalués · 5 sans historique [Voir ces produits →]   │
│  Évalué sur les 30 derniers jours (du 11 nov. au 10 déc.)  [? Comprendre]│
└──────────────────────────────────────────────────────────────────────────┘
┌ Produits évalués ┐ ┌ Erreur moyenne ┐ ┌ Prédictions ┐ ┌ Durée de calcul ┐
│ 25 / 30          │ │ 14 % des ventes│ │ 750         │ │ 8,5 s           │
└──────────────────┘ └────────────────┘ └─────────────┘ └─────────────────┘
┌─ Algorithmes comparés ───────────────────────────────────────────────────┐
│ Algorithme        Erreur (% ventes)  Retenu pour        Détail            │
│ RegressionLin.        14 %           25 produits  ★     [ ▸ ]             │
│ Ridge                 14 %            0 produit                           │
│ XGBoost               16 %            0 produit                           │
│ LightGBM              18 %            0 produit          [Voir les prévisions →]
└──────────────────────────────────────────────────────────────────────────┘
▸ Détails techniques (MAE, RMSE, MAPE, exécution, historique)   (replié)
```

### Maquette mobile (390 px)

```
Modèles IA
[ Entraîner les modèles ]
┌ ● À SURVEILLER ─────────────┐
│ Erreur moyenne : 14 % des   │
│ ventes · 25/30 produits     │
│ [Voir les 5 sans prévision] │
└─────────────────────────────┘
┌ RegressionLineaire ★ ───────┐
│ Erreur 14 %  · 25 produits  │
│ Retenu                      │
└─────────────────────────────┘
┌ Ridge ──────────────────────┐   (cartes, plus de tableau à 7 colonnes)
▸ Détails techniques
```

### Composants

- **Réutilisés :** `OperationsHeading`, `OperationsMetric`, `ops-surface`, `ops-pill`, `ops-ledger-cards` (mobile), jetons `--md-*`, `Button`, composants `ui/` (infobulle ou `Collapsible` pour le glossaire et les détails, déjà dans Radix).
- **Nouveaux :** `ReliabilityVerdict`, `AlgorithmComparison`, `ProductsToWatch`, `TechnicalDetails`, et le hook `useModelsOverview` + fonctions pures `lib/models-overview.ts` (niveau, tri, issue d'entraînement). Graphique d'historique du score avec `recharts` (déjà installé) **uniquement** si l'historique (#19) est retenu : aucune nouvelle dépendance.

### Changements backend (additifs, sans toucher au moteur de prévision)

- **Option A (sans changer le moteur) :** un endpoint `GET /api/forecasting/modeles/overview/` qui renvoie `run{id, status, created_at, completed_at, horizon, evaluation_start/end, products_total, products_evaluated, products_failed, errors[]}`, `models[]` (métriques moyennes, produits évalués, `chosen_count` depuis `Prediction.modele_utilise`) et une **erreur relative approchée** = somme des MAE par produit / somme des ventes moyennes journalières récentes (calculée depuis `MouvementStock`). Les deux endpoints actuels restent inchangés.
- **Option B (propre, mais touche le moteur, donc à décider par vous) :** stocker dans `Modele` l'erreur absolue totale et le volume de la fenêtre d'évaluation pour calculer le WAPE exact, et un champ `baseline_error` pour comparer à une prévision naïve.
- **Historique (facultatif) :** `GET /api/forecasting/runs/?limit=10`.

### Plan de migration sans casser la page actuelle

1. Lots 1 à 3 de §4 sur la page actuelle (valeur immédiate, risque faible).
2. Lot 5 : endpoint `overview` additif (l'ancien reste utilisé par la page tant que la nouvelle n'est pas prête).
3. Construire `ReliabilityVerdict`, `AlgorithmComparison` et `TechnicalDetails` dans `components/models/`, derrière le même chemin `/models`, d'abord en bas de la page actuelle, puis en les montant en haut quand ils sont complets.
4. Retirer les blocs devenus redondants (indicateurs et « Dernière évaluation »), puis les champs morts de l'API une fois plus aucun client ne les lit.
5. Vérifications à chaque étape : `npm run validate`, `python manage.py test apps`, parcours navigateur des 9 états de ce rapport à 1440 et 390 px, clair et sombre, fr et en, test de contraste AA des thèmes.

## 6. Questions pour vous

1. **Public cible :** gestionnaire de stock non technique (verdict et phrases simples, détails repliés) ou profil technique (métriques en avant) ? Ma recommandation : gestionnaire, détails repliés.
2. **Entraîner depuis cette page :** à garder ? Et pour **qui** : tous les utilisateurs aujourd'hui, réservé aux administrateurs, ou bouton ailleurs (page Prévisions) ? Je ne modifie pas les permissions, mais la page les rend visibles à tous.
3. **Définition de « fiable » :** quels seuils d'erreur relative acceptez-vous (par exemple < 15 % fiable, 15 à 30 % à surveiller, > 30 % peu fiable) ? Ils doivent venir du métier, pas du code.
4. **Option A ou B** pour l'erreur relative : approximation côté API sans toucher au moteur, ou modification du moteur pour un WAPE exact ?
5. **Historique des exécutions :** utile (10 dernières, courbe du score) ou superflu pour l'instant ?
6. **Taille du catalogue visée :** quelques dizaines de produits (comme ici) ou plusieurs milliers ? Au-delà de quelques milliers, la durée d'entraînement et le délai de 20 minutes deviennent un sujet (#17).

## 7. Résumé

1. Verdict : **corrections ciblées d'abord, refonte de la hiérarchie ensuite**.
2. Bug majeur : un entraînement partiel s'affiche comme une erreur et ne recharge pas la page.
3. Chiffres trompeurs : seuils de score sans sens métier, « Modèles actifs » = algorithmes testés, « Produits évalués » lu sur le mauvais modèle, erreurs de chargement présentées comme « aucun modèle ».
4. Manques : verdict, explication des métriques, produits sans prévision, algorithme retenu, historique.
5. Points solides à garder : composants `ops-*`, accessibilité du tableau, thèmes, honnêteté de la note sur le score.
6. À signaler hors périmètre : tout utilisateur connecté peut lancer l'entraînement, quota de 20 par heure non affiché, durée qui dépasse 20 minutes au-delà d'environ 7 000 produits (extrapolé).
7. Aucun fichier du projet n'a été modifié ; en attente de votre validation et de vos réponses du §6.

## 7. Mise en œuvre (2026-12-12)

Décisions de l'utilisateur appliquées : public non technique, pas d'historique des exécutions (seul le statut de la dernière tentative est affiché), entraînement 100 % local (aucune clé API), bouton conservé, option A (WAPE calculé côté API sans toucher au moteur).

- **Backend** (`3d3dfb8`) : `GET /api/forecasting/modeles/overview/` (`apps/forecasting/overview.py`), 7 requêtes constantes, 19 tests. Les anciens endpoints sont inchangés.
- **Frontend** (`346380f`) : page réécrite (verdict, 4 indicateurs, algorithmes comparés, produits sans prévision, détails techniques repliés), états chargement / erreur avec « Réessayer » / vide, suivi de l'entraînement avec issue réussie / partielle / échouée / quota, annonce accessible, textes fr et en. 101 tests frontend et 484 tests backend passent.
- **Vérifié dans Chromium** (copies de la base) : états normal, vide, valeurs extrêmes (15 algorithmes, nom de 120 caractères), erreur 500, entraînement réussi, partiel et échoué ; 1440 px et 390 px ; aucun débordement horizontal.
- **Non vérifié** : lecteur d'écran réel, Safari, tactile, worker `qcluster` arrêté (seul l'indice après 30 s est prévu), un contrôle sans nom signalé après un entraînement (probablement le bouton de fermeture de la notification, composant partagé).
- **Non décidé** : qui peut lancer l'entraînement (inchangé : tout utilisateur connecté, quota de 20 par heure), nombre réel de produits, seuils 30 % / 50 % (conventions du secteur, à confirmer).
