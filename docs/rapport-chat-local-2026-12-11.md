# Rapport final : moteur de chat local (2026-12-11)

Lots 0 et (a) à (f), branche `feat/design-system-m3`. Dernier commit : `95bb9a4`.

## Ce qui existe

- **Le chat répond sans clé API.** Un moteur local (`backend/apps/forecasting/assistant/`) comprend 20 intentions en français et en anglais. Il interroge la base en lecture seule et répond par un texte, un tableau, des suggestions et un lien.
- **L'accès aux données est centralisé** dans `apps/core/access.py` : le chat ne montre jamais plus que l'API au même utilisateur. `DOCUMENT_READ_POLICY` vaut `shared` par défaut et peut passer à `owner`.
- **Débit limité** : 30 requêtes par minute (throttle `chat`).
- **L'IA est un dernier recours, désactivée par défaut** (`CHAT_LLM_ENABLED=False`). Elle reçoit la question (500 caractères au plus) et la liste des intentions, jamais de données. Le moteur local valide puis exécute sa proposition. Plafond : 20 appels par jour.
- **Aucune dépendance ajoutée.**
- **Frontend (lot f)** : tableau accessible, boutons de suggestion et de précision (actifs sur le dernier message seulement), lien vers la page concernée, source et date.

## Résultats mesurés

| Mesure | Avant | Après |
|---|---|---|
| Intentions sur des questions jamais vues (avant réglage) | 17,5 à 35 % (ancien moteur) | 72,5 à 77,5 % |
| Corpus de 235 questions | n/a | 99,6 % d'intentions, 100 % d'entités |
| Temps, 5 029 produits | n/a | médiane 5 ms, pire 43 ms |
| Temps, 10 029 produits | n/a | médiane 9,4 ms, pire 107 ms |

- Requêtes SQL par réponse : de 0 à 3.
- Premier appel à froid : 1,9 à 3,2 s (chargement du code).
- Tests backend : 462 OK (lot e). Tests frontend : 91 OK (lot f). ESLint : 0 erreur, 1 avertissement (`BackupCard.tsx`, hors chat).

## Ce qui n'est pas atteint ou pas couvert

- **L'objectif de 90 % n'est pas atteint** sur les tournures inédites (72,5 à 77,5 %). Le corpus de 235 questions mesure la non-régression, pas la généralisation, car les règles ont été écrites en le lisant. Erreur connue : « chez qui on achète le coca-cola ? ».
- Mouvements de stock et prévisions restent partagés même en mode `owner` (décision documentée).
- Le plafond IA est compté par processus ; il n'est partagé que si `CACHES` l'est.
- Si l'IA est activée, le texte tapé par l'utilisateur part chez le fournisseur (Gemini).

## Non vérifié

- Le format réel de la réponse Gemini (aucun appel réseau réel).
- Les réponses sur alertes, ventes livrées et remboursements non réglés : vues vides sur la copie de la base, chiffres confirmés seulement par des tests sur données fictives.
- Les précisions de produits ambigus dans le navigateur (aucun cas dans la copie).
- Un lecteur d'écran réel, Safari, un appareil tactile, le défilement au clavier de la zone du tableau.

## Défaut corrigé en route (lot f)

Au démarrage direct en anglais, `i18n.resolvedLanguage` restait à `fr` (paquet anglais ajouté après l'initialisation, depuis `8b41642`) : nombres et dates s'affichaient au format français et le chat recevait `language: "fr"`. Corrigé dans `frontend/src/utils/i18n.ts`.

## Pour la suite

- Passer de 75 % vers 90 % : lire le journal anonyme `predistock.chat.unknown` après quelques semaines d'usage réel, puis enrichir le vocabulaire.
- À faire par l'utilisateur : push et PR, lancer OneDrive et redémarrer `runserver`, dérouler `docs/recette-design-system-m3-2026-12-11.md`.

## Mise à jour : élargissement du vocabulaire (commit `ec10957`)

- **Mesure sur trois jeux de questions neuves**, chacun passé une seule fois avant tout réglage : 71,9 % (64 questions), 53,5 % (43) et 46,9 % (32). Les deux derniers sont volontairement des paraphrases éloignées. **Sur ce type de tournure, le moteur à règles plafonne autour de 50 %.** Les 72 à 77 % mesurés plus haut valent pour des tournures plus proches du vocabulaire métier.
- Après réglage, ces jeux montent à 100 %, 97,7 % et 87,5 %, mais ces chiffres ne prouvent rien : ils ont servi à régler les règles. Le seul chiffre honnête est celui d'avant réglage.
- **Défaut corrigé** : « comment **ça** marche ? » était compris comme « chiffre d'affaires » (« ça » devenait « ca » après le retrait des accents).
- **Vocabulaire ajouté** : fautes courantes, « ne sont plus disponibles », « niveau minimal », « on aura », « racheter », « ponctuel », « argent immobilisé », « n'ont pas été vendus », « avertissements », équivalents anglais (« left », « number of », « hasn't sold »…).
- **Non traité** : les noms de produits en anglais (« rice », « oil ») ne retrouvent pas des produits nommés en français ; c'est propre aux données de chaque entreprise.
- **Corpus de non-régression** : 235 → 353 questions (les questions des trois jeux désormais réussies), 99,7 % d'intentions, 100 % d'entités. 462 tests backend OK.
- **Journal des questions non comprises** : jusqu'ici `predistock.chat.unknown` n'était écrit nulle part. Il l'est maintenant dans `backend/logs/chat-inconnu.log` (1 Mo par fichier, 3 sauvegardes, ignoré par Git, jamais pendant les tests). Il contient la langue, l'issue de l'IA et les 200 premiers caractères de la question, sans identifiant d'utilisateur : le texte tapé peut quand même contenir un nom ou un montant. À lire après quelques semaines d'usage réel : c'est la seule mesure qui compte pour la suite.

## Vérifications complémentaires (2026-12-11)

- **Réponses contre la base** (copie, ORM) : ventes (0 livrée sur 11, statuts « En attente » et « Annulé » détaillés), achats (141 000 + 24 000 + 114 600 = 279 600 Ar), remboursement réglé de 2 500 Ar (0 non réglé), aucune alerte : les chiffres du chat concordent avec la base.
- **Défaut trouvé et corrigé** (`3832563`) : « stock du riz » renvoyait les 29 produits quand le produit s'appelle « Riz Makalioka premium sac de cinquante kilogrammes ». Le nom n'était retenu que si la moitié de ses mots figurait dans le message. Un produit est maintenant retenu si le message cite exactement un mot qui le distingue (3 lettres ou plus, hors vocabulaire courant, présent dans au plus 3 noms) ; deux produits en « riz » déclenchent une question de précision. Tests : 3 nouveaux (ils échouent sur l'ancien code), 465 tests backend OK.
- **Précision de produit dans le navigateur** : deux boutons, le clic répond avec la ligne du produit choisi.
- **Clavier** : la zone du tableau reçoit le focus et défile aux flèches (0 → 57 px).
- **Navigateurs** : Chromium, Firefox et WebKit (moteur de Safari, version Playwright) donnent le même résultat sur 11 pages et le chat (tableau, précision de produit), en clair et en sombre, à 1440 et 390 px.
- **Toujours non vérifié** : lecteur d'écran, Safari réel, appareil tactile réel, réponse réelle de Gemini, serveur de production.
