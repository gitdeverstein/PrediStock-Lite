# Audit du backend — 15 novembre 2026

L’analyse a identifié des défauts de droits, de cohérence des stocks et de montants. Elle a été menée sans modifier le backend ni la base de données de l’application : les reproductions ci-dessous utilisent une base SQLite temporaire en mémoire, migrée depuis le projet, et des comptes de test. Les anomalies observées justifient des tests de non-régression et des corrections ciblées avant utilisation avec des données sensibles.

La précédente exécution des vérifications backend de cette session a signalé `manage.py check` réussi et **264 tests réussis**. Ces tests ne couvraient pas les scénarios reproduits ci-dessous. Cet audit ne constitue pas une validation exhaustive ni un test d’intrusion.

## Défauts confirmés

### 1. Un utilisateur peut modifier le remboursement d’un autre — priorité critique

**Reproduction :** Alice possède une vente et un remboursement associé. En tant que Bob, un `PATCH` de la vente renvoie **403**, mais un `PATCH` de son remboursement renvoie **200** et modifie le montant de 20 à 99. La protection des documents et celle des remboursements ne sont donc pas équivalentes.

**Cause :** `RemboursementViewSet` utilise seulement `IsAuthenticated` et expose les remboursements de tous les utilisateurs. Le modèle représente le document source par `source_type` et `source_id`, sans clé étrangère permettant automatiquement de retrouver son propriétaire.

**Impact :** un utilisateur connecté peut potentiellement consulter, modifier ou supprimer des remboursements appartenant à un autre utilisateur. La démonstration porte sur la modification ; les autres opérations résultent des permissions et de la vue générique et doivent également être testées.

**À corriger :** définir les droits pour chaque type de remboursement, filtrer les listes et protéger chaque écriture selon le propriétaire ou le rôle ; définir explicitement le traitement des remboursements sans document source. Vérifier les transactions et les accès entre utilisateurs.

Sources : `backend/apps/commandes/views.py:24`, `backend/apps/commandes/views.py:96`, `backend/apps/commandes/models.py:265`, `backend/apps/accounts/permissions.py:19`.

### 2. Les montants d’un document ne suivent pas la modification de ses lignes — priorité haute

**Reproduction :** une vente a un total de 20 et une ligne de 2 unités à 10. La modification de la quantité à 3 via `PATCH /api/commandes/produit-dv/{id}/` réussit (**200**) ; la ligne vaut alors 30, mais le total de la vente reste à 20.

**Cause :** le total est calculé lors de la création du document avec ses lignes. Les opérations ultérieures sur les lignes synchronisent les mouvements de stock, mais ne recalculent pas le total du document. Le même schéma existe pour les lignes d’achat ; le cas reproduit concerne la vente.

**Impact :** montant et état de paiement erronés, indicateurs et rapports financiers incorrects. La suppression ou l’ajout d’une ligne après création doit aussi être vérifié.

**À corriger :** recalculer les totaux à chaque création, modification et suppression de ligne, dans la même transaction que la modification et les mouvements de stock ; arrêter une règle explicite pour les remises et les documents sans ligne. Ajouter des tests pour les achats et les ventes.

Sources : `backend/apps/commandes/serializers.py:97`, `backend/apps/commandes/serializers.py:225`, `backend/apps/commandes/signals.py:40`, `backend/apps/commandes/models.py:184`.

### 3. Une sortie sur le produit parent peut consommer le stock alloué aux variantes — priorité haute

**Reproduction :** produit parent avec 100 unités, dont 90 dans une variante. Une sortie de 20 unités sur le parent, sans variante, réussit. Le parent passe à 80, la variante conserve 90 et le stock non alloué devient **−10**.

**Cause :** le service contrôle le stock non alloué lors d’une allocation vers une variante. Pour les autres sorties sans variante, il vérifie seulement que le stock total du parent reste positif, sans tenir compte du stock déjà alloué.

**Impact :** incohérence entre le stock total et les variantes, et risque de promettre ou de vendre des quantités qui ne sont plus disponibles.

**À corriger :** imposer l’invariant `stock parent >= somme des stocks des variantes` pour toute opération concernée, y compris sorties, rebuts, ajustements et compensations ; effectuer le contrôle dans la transaction avec les protections de concurrence appropriées. Tester les opérations simultanées avec la base de production ciblée.

Sources : `backend/apps/stock/services.py:42`, `backend/apps/stock/services.py:52`, `backend/apps/catalogue/models.py:110`.

### 4. Une remise peut dépasser le prix d’une ligne modifiée — priorité haute

**Reproduction :** une ligne de vente dont le montant brut est 30 accepte une modification avec une remise de 100 (**200**). Son montant calculé devient **−70**.

**Cause :** la validation d’une remise supérieure au montant brut existe dans `SaleLineInput`, utilisé pour créer une vente avec ses lignes, mais elle n’est pas répétée dans le parcours de modification directe d’une ligne. Le modèle vérifie les valeurs négatives individuellement sans vérifier leur rapport.

**Impact :** lignes financières négatives incohérentes ; si les totaux sont recalculés, le problème peut aussi fausser le total ou déclencher une erreur.

**À corriger :** appliquer la même règle pour création et modification, en tenant compte des valeurs existantes lors d’un `PATCH`. Ajouter des tests pour les deux parcours et les remises aux limites.

Sources : `backend/apps/commandes/serializers.py:26`, `backend/apps/commandes/serializers.py:137`, `backend/apps/commandes/models.py:240`.

### 5. L’en-tête CSRF manque dans la réponse CORS — priorité haute pour les déploiements à origines distinctes

**Reproduction côté serveur :** une requête préalable `OPTIONS /api/accounts/login/` depuis l’origine autorisée `http://localhost:5173`, demandant les en-têtes `content-type,x-csrftoken`, reçoit une réponse **200** dont `Access-Control-Allow-Headers` ne contient pas `x-csrftoken`.

**Impact déduit du contrat navigateur :** lorsque le frontend et le backend ont des origines distinctes, le navigateur refuse l’envoi d’une requête utilisant cet en-tête, notamment la connexion et les actions protégées. La reproduction vérifie la réponse serveur ; elle n’a pas été réalisée de bout en bout avec un navigateur et les deux serveurs en marche.

**À corriger :** autoriser explicitement l’en-tête CSRF utilisé par le client, puis vérifier une connexion et une opération authentifiée depuis l’origine exacte du frontend, sans élargir inutilement les origines autorisées.

Sources : `backend/config/settings.py:49`, `backend/config/settings.py:101`, `frontend/src/lib/api-client.ts:42`, `backend/apps/accounts/views.py:98`.

## Point nécessitant une décision métier

### Statut utilisateur et désactivation effective — priorité à clarifier

**Comportement reproduit :** un compte avec `status='inactive'` et `is_active=True` continue à s’authentifier. Le champ `status` est distinct du champ Django `is_active`, qui est celui utilisé pour empêcher l’authentification. Le sérialiseur utilisateur expose `status`, mais pas `is_active`.

**Risque :** si le statut « inactive » est censé désactiver l’accès, l’interface peut donner une fausse assurance. L’audit ne peut pas déterminer si ce champ sert seulement à l’affichage ou constitue une commande métier de désactivation.

**À décider puis corriger si nécessaire :** choisir une seule source de vérité pour l’activation, synchroniser l’interface et le backend, et invalider les sessions existantes lorsque l’accès est retiré. Tester la connexion et l’utilisation d’un jeton déjà émis.

Sources : `backend/apps/accounts/models.py:24`, `backend/apps/accounts/serializers.py:11`, `backend/apps/accounts/views.py:115`, `backend/apps/accounts/permissions.py:4`.

## Ordre recommandé

1. Corriger les droits sur les remboursements et la configuration CORS, puis ajouter les tests d’accès et de connexion entre origines.
2. Rétablir l’invariant entre produits parents et variantes, avec des tests de mouvements et de concurrence.
3. Unifier la validation des remises et recalculer les totaux de vente et d’achat transactionnellement.
4. Clarifier le sens de la désactivation des comptes, puis sécuriser le parcours correspondant.

Les scénarios ci-dessus ont été exécutés avec des clients de test Django et une base en mémoire. Aucune correction backend n’a été apportée pendant cet audit.
