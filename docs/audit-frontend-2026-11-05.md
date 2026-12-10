# Audit du frontend — 5 novembre 2026

**Décision recommandée : conserver le design général et améliorer progressivement la fiabilité et l’ergonomie.** La navigation latérale, les cartes, les composants partagés et les pages chargées à la demande constituent une base réutilisable. Une refonte graphique ne résoudrait pas les défauts de gestion des erreurs, de session et de pagination identifiés.

## Vérifications réalisées

- `npm run validate` : réussi. Vérification TypeScript, 11 tests de contrats HTTP réussis, construction de production réussie.
- `npm run lint` : échec, **83 erreurs et 11 avertissements**. Ces diagnostics ne sont pas tous des pannes : ils comprennent du typage permissif, des règles React et des dépendances d’effets à examiner.
- Construction : fichier JavaScript principal de **576,81 kB**, soit **182,57 kB compressés**, avec avertissement de taille ; graphiques partagés de 319,53 kB et page Fournisseurs de 397,80 kB avant compression. Ce sont des tailles de fichiers, pas une mesure du temps de chargement réel.
- Navigateur Chrome isolé, version de production locale : tableau de bord et paramètres à 1440 × 1000, menu réduit, page Produits à 390 × 844, préférences corrompues et activation du drapeau interne de thème sombre.
- Aucun compte réel utilisé et aucune écriture dans la base de données. L’API n’était pas joignable depuis le navigateur de test. Les parcours métier authentifiés restent à vérifier avec le serveur actif.
- La tentative de réponses API simulées n’a pas permis d’ouvrir l’inventaire sur mobile : sa présentation complète n’est donc pas validée visuellement. Les risques de débordement ci-dessous proviennent du code.

## Corrections prioritaires

### 1. Écran blanc si les préférences locales sont invalides — priorité haute

**Reproduit dans le navigateur.** En plaçant une valeur JSON mal formée dans `predistock-settings`, puis en ouvrant `/login`, une exception `JSON.parse` laisse la racine de l’application vide. Le lecteur de préférences est appelé globalement et aucune frontière de récupération d’erreur React ne protège l’application.

Sources : `frontend/src/hooks/useSettings.ts:29`, `frontend/src/App.tsx:64`.

À faire : lecture protégée, validation des valeurs, retour aux préférences par défaut, écran de récupération global et protection du contenu des pages. Tester aussi l’échec du chargement d’une page à la demande.

### 2. Données indisponibles présentées comme un stock sain — priorité haute

**Reproduit avec l’API inaccessible.** Le tableau de bord affiche une erreur de connexion, mais également des valeurs nulles et « Tous vos stocks sont en bon état ». L’absence de résultat après une erreur ne permet pas de conclure à l’absence de produits critiques. La page Produits affiche pour sa part « Failed to fetch » sans bouton de nouvelle tentative.

Sources : `frontend/src/pages/Dashboard.tsx:237`, `frontend/src/pages/Dashboard.tsx:577`, `frontend/src/pages/Products.tsx:542`.

À faire : distinguer chargement, résultat vide, erreur et données anciennes ; afficher « Données indisponibles » et une action Réessayer. Conserver les données précédentes uniquement en indiquant qu’elles peuvent être périmées.

### 3. Listes et graphiques potentiellement incomplets au-delà de 100 produits — priorité haute

**Défaut confirmé par lecture croisée frontend/backend ; non reproduit sur une base volumineuse.** Plusieurs requêtes demandent `page_size=1000`, mais le serveur impose `max_page_size=100`. Le frontend utilise la première page sans suivre `next`. Cela affecte notamment les alertes de Stock, la liste de produits utilisée dans cet écran et le graphique de répartition par catégorie du tableau de bord. Les alertes peuvent être tronquées à 100 produits par statut.

Sources : `frontend/src/pages/Stock.tsx:308`, `frontend/src/pages/Stock.tsx:376`, `frontend/src/pages/Dashboard.tsx:172`, `backend/apps/catalogue/views.py:32` et `:206`.

À faire : pagination serveur pour les listes et agrégations serveur pour les graphiques ; à défaut, parcourir toutes les pages avec une concurrence limitée. Vérifier avec au moins 101 produits concernés.

### 4. Parcours de session incomplet — priorité haute

**Accès à l’interface sans session reproduit.** `/dashboard` s’affiche avec un utilisateur local absent, au lieu de rediriger vers la connexion. `Layout` ne vérifie pas la session. Les permissions backend existent : ce constat ne démontre pas un accès non autorisé aux données.

**Risque complémentaire identifié dans le code :** le bouton de déconnexion appelle la fonction asynchrone `logout()` puis change immédiatement de page. Cette navigation peut interrompre la requête serveur avant sa fin ; ce scénario n’a pas été reproduit avec une session réelle.

Sources : `frontend/src/components/Layout.tsx:11`, `frontend/src/components/Header.tsx:114`, `frontend/src/contexts/AuthContext.tsx:100`, `backend/config/settings.py:213`.

À faire : garde de navigation avec état de vérification de session, gestion centralisée de l’expiration, attente de la déconnexion avant navigation et invalidation des données mises en cache lors du changement de compte.

## Améliorations ciblées du design et de l’usage

| Sujet | Constat | Amélioration recommandée |
| --- | --- | --- |
| Menu réduit | Confirmé : les sous-menus Tableau de bord et Achats & Ventes ne sont pas rendus en mode réduit. Onze liens de navigation se retrouvent aussi sans texte ni `aria-label`. | Sous-menu accessible au clic sur l’icône, libellés accessibles et infobulles. Ouvrir le groupe correspondant à la page active. |
| Mobile | Le code impose trois actions en ligne dans l’en-tête Produits. La navigation d’inventaire demande au moins 396 px avant les marges, et les actions ne reviennent pas à la ligne. L’écran d’erreur mobile a été observé, mais pas l’inventaire chargé. | Empiler les actions sur petit écran, autoriser leur retour à la ligne et limiter le défilement horizontal aux tableaux. Vérifier à 360, 390 et 768 px avec données. |
| Paramètres d’apparence | Le bouton Enregistrer n’a pas de gestionnaire. Le format de date n’est pas lié à un état persistant, tandis que la couleur s’applique immédiatement. | Un comportement cohérent : enregistrement explicite fonctionnel, ou application immédiate clairement indiquée. |
| Thème sombre | Le drapeau interne ajoute bien la classe `dark`, mais le fond reste clair ; aucune palette sombre dédiée dans le CSS global. Aucun commutateur sombre visible dans l’écran Paramètres examiné. | Ne proposer cette fonction que lorsqu’elle couvre réellement les composants. Remplacer les couleurs figées par les variables communes. |
| Indicateurs de démonstration | La carte « Précision des Prévisions » affiche toujours 94,2 % et +2,1 %. Le caractère fictif est indiqué, mais ces chiffres restent très visibles parmi les indicateurs opérationnels. | Utiliser les mesures réelles ou un état indisponible ; réserver les chiffres fictifs à un mode démonstration explicite. |
| Cohérence visuelle | La base est lisible sur ordinateur. Cartes, ombres et couleurs sont cependant personnalisées à plusieurs endroits ; messages et libellés mélangent français et anglais. | Harmoniser les cartes et boutons existants, la terminologie française et les états de chargement/erreur. |

Sources principales : `frontend/src/components/AppSidebar.tsx:110` et `:169`, `frontend/src/pages/Products.tsx:546`, `frontend/src/components/products/InventoryPanel.tsx:40`, `frontend/src/pages/Settings.tsx:156`, `frontend/src/index.css`, `frontend/src/components/MetricCard.tsx`, `frontend/src/pages/Dashboard.tsx:386`.

## Ordre de réalisation proposé

1. Corriger l’écran blanc, les états d’erreur trompeurs, la pagination et le parcours de session. Ajouter des tests de régression couvrant ces comportements.
2. Rendre le menu réduit et les écrans Produits/Inventaire utilisables sur mobile ; rendre les paramètres d’apparence cohérents et les boutons accessibles au clavier.
3. Résoudre les diagnostics de contrôle qualité par catégories, puis inclure ce contrôle dans `validate` et l’intégration continue. Actuellement, les deux peuvent réussir sans exécuter le lint.
4. Mesurer les chargements avec des données et une connexion représentatives avant de modifier le découpage des fichiers. Conserver la structure actuelle de pages chargées à la demande.

**Critères de réussite :** aucune page blanche avec préférences invalides ; aucune assurance de stock sain en cas d’échec API ; données complètes au-delà de 100 produits ; session expirée traitée clairement ; navigation disponible en mode réduit ; pas de débordement global sur mobile ; paramètres effectivement sauvegardés ; tests et contrôle qualité réussis.

## Preuves locales

- [Tableau de bord sur ordinateur](<C:/Users/User/.codex/visualizations/2026/11/05/01a1aa74-5816-7041-b66a-6293bf0a0c1e/dashboard-desktop.png>)
- [Menu réduit](<C:/Users/User/.codex/visualizations/2026/11/05/01a1aa74-5816-7041-b66a-6293bf0a0c1e/sidebar-collapsed.png>)
- [Erreur Produits sur mobile](<C:/Users/User/.codex/visualizations/2026/11/05/01a1aa74-5816-7041-b66a-6293bf0a0c1e/products-mobile-offline.png>)
- [Résultats des contrôles navigateur](<C:/Users/User/.codex/visualizations/2026/11/05/01a1aa74-5816-7041-b66a-6293bf0a0c1e/browser-results.json>)

Le code applicatif n’a pas été modifié pendant cet audit. La construction de production a été régénérée et ce rapport a été ajouté.
