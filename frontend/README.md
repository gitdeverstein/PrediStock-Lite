# Interface PrediStock

React, TypeScript et Vite. Node.js 22.13 ou plus récent (23 exclu) ; l’intégration continue utilise la version 22.
Depuis ce dossier : `npm ci`, puis `npm run dev`.

## Configuration et appels

`VITE_API_URL` définit le serveur (`http://localhost:8000` par défaut). Le module `src/lib/api-client.ts` normalise `/api`, envoie le cookie de session et prépare la protection CSRF. Les adresses API et médias se déduisent de cette configuration.

- `api.get/post/...` renvoie une réponse Axios ; lire `response.data`. L’intercepteur désencapsule seulement le corps `StandardResponse` et préserve les en-têtes et les fichiers binaires.
- `apiFetch` renvoie une réponse native et laisse son enveloppe JSON intacte pour les anciens services. Il applique la même politique de cookies et de CSRF.
- Ne pas ajouter de lecture du jeton depuis le stockage local. Les anciennes valeurs sont supprimées à la reprise de session.
- `src/services/jobService.ts` attend l’état réel des imports et des prévisions avant d’annoncer un succès. Les états partiels ou échoués restent des erreurs visibles.

Le bouton **Traitements** suit les tâches de l’utilisateur, permet leur relance et propose la vérification des lignes OCR. L’application des quantités nécessite une confirmation. Après confirmation, l’inventaire se recharge.

## Composants et validation

Les pages Produits et Stock orchestrent les états et les actions. Leurs sept panneaux d’affichage sont dans `src/components/products/` et `src/components/stock/`. La navigation utilise le Layout persistant et les pages chargées à la demande.

- `npm run typecheck` : configurations applicative et outillage.
- `npm test` : contrats HTTP, chat, prévisions et suivi asynchrone.
- `npm run build` : contrôle TypeScript puis construction.
- `npm run validate` : vérifications, tests et construction.

Le build peut encore signaler un bundle de plus de 500 kB ; cet avertissement ne bloque pas la construction. Les tests de contrats ne remplacent pas une recette manuelle dans un navigateur ni une validation avec les fournisseurs OCR réels.

## Tests dans le navigateur

`npm run test:e2e` pilote les pages du module « Achats & Ventes » et vérifie qu’une action faite sur l’une se voit sur les autres (achats, ventes, remboursements, transactions, analyse). Il contrôle aussi le focus clavier de la boîte d’import des données.

- Première fois : `npx playwright install chromium`.
- Les tests démarrent leurs propres serveurs (API sur 8100, interface sur 5180) avec une base neuve dans le dossier temporaire du système. Votre base et vos serveurs ne sont pas touchés.
- L’environnement Python du backend doit être installé (`venv-django` ou `venv`, sinon `E2E_PYTHON`).
- En cas d’échec : `npx playwright show-trace test-results/<dossier>/trace.zip`.
- Un commentaire « Comportement actuel » signale un comportement figé tel quel, à mettre à jour le jour où il est corrigé.
- Ces tests ne font pas partie de `npm run validate`.
