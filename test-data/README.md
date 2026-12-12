# Jeu de données de test PrediStock

Données **entièrement fictives** (e-mails en `@example.invalid`, aucune personne ni entreprise réelle),
réunies dans un classeur Excel que l'on importe en ligne de commande ou depuis les Paramètres.

> Faites vos essais sur **une copie** de `backend/db.sqlite3` ou sur une base neuve. Le mode « effacer »
> supprime les données métier de la base utilisée.

## Contenu

| Fichier | Rôle |
| --- | --- |
| `predistock_donnees_completes.xlsx` | Jeu complet : 10 catégories, 15 fournisseurs, 150 produits, 18 mois d'activité (achats, ventes, mouvements, remboursements, paiements, inventaires) |
| `invalides/` | Fichiers volontairement faux, pour vérifier que l'import les refuse sans rien écrire |

La feuille `LISEZMOI` du classeur identifie le format. Des produits « Test limite - … » couvrent les cas
particuliers : rupture, stock sous le seuil, surstock, aucun mouvement, historique court. Le classeur contient
aussi deux noms presque identiques, un nom très long, un prix nul, des quantités décimales et des lots périmés.

## Cas limites et résultats attendus

Valeurs du classeur généré avec les options par défaut (taille `normal`, graine `1234`, date `2026-12-12`),
après un import en mode « effacer ». Avec d'autres options, les quantités changent.

| Cas | Élément à chercher | Résultat attendu |
| --- | --- | --- |
| Rupture de stock | `SKU-0001` Test limite - rupture de stock | Stock 0 : statut « Rupture », le chat le confirme. **Pas de prévision** : plus aucune vente depuis plus de six mois |
| Sous le seuil | `SKU-0002` Test limite - sous le seuil | 18 pour un seuil de 50 : statut « Stock faible » |
| Surstock | `SKU-0003` Test limite - surstock | 4 953 pour un seuil de 20 : statut « En stock » (l'application n'a pas de statut « surstock ») |
| Aucun mouvement | `SKU-0004` Test limite - aucun mouvement | Stock 0, aucune ligne dans l'historique, pas de prévision |
| Historique court (moins de 10 points) | `SKU-0005` Test limite - historique court | 16 pour un seuil de 10. Une prévision est tout de même calculée et annonce une rupture : à lire avec prudence |
| Prix à 0 | `SKU-0006` Test limite - échantillon gratuit | Le chat répond que le produit n'a pas de prix renseigné |
| Noms très proches | `SKU-0008` à `SKU-0010`, les trois « Câble USB-C » | « stock de cable usb ? » : le chat demande lequel. Avec le nom exact « Câble USB-C 1 m », il répond directement |
| Nom long et accentué | `SKU-0011` Thé aux écorces d'agrumes… | Affichage sans débordement, accents conservés dans les exports |
| Quantités décimales | Produits en Kg ou en L, dont `SKU-0011` | Quantités comme 16,25, sans arrondi |
| Lots périmés | `SKU-0012` Yaourt à la vanille | Plusieurs lots dont la date d'expiration est passée. D'autres lots expirent sous 30 jours |
| Fournisseur sans produit | Halle Maquette (actif) | Présent dans la liste des fournisseurs, sans aucun produit |
| Fournisseur inactif | Centrale Gabarit | Marqué inactif |
| Ventes livrées, en attente, annulées | Achats & Ventes, ventes | 2 723 livrées, 19 en attente, 94 annulées |
| Achats livrés, en attente, annulés | Achats & Ventes, achats | 413 livrés, 7 en attente, 26 annulés |
| Paiements partiels | Ventes | 225 ventes payées en partie |
| Inventaires avec écarts | 7 inventaires, le dernier non clôturé | 40 lignes où la quantité comptée diffère de la quantité théorique |

La commande `manage.py prevision` se termine par une erreur qui liste les produits sans historique récent
(dont `SKU-0001` et `SKU-0004`). Les prévisions des autres produits sont enregistrées.

## Avant d'importer

Depuis `backend/` (PowerShell) :

```powershell
.\venv-django\Scripts\python.exe manage.py migrate
.\venv-django\Scripts\python.exe manage.py preparer_donnees_test
```

La seconde commande crée les comptes cités par le jeu : `test_admin`, `test_gestionnaire`, `test_analyste` et
`test_vendeur`. Ils n'ont **aucun mot de passe** : personne ne peut s'y connecter tant qu'un administrateur n'en
a pas défini un (`manage.py changepassword test_admin`). Un compte existant n'est pas modifié.

## Voie 1 : la ligne de commande

```powershell
# Vérifier et prévisualiser, sans rien écrire
.\venv-django\Scripts\python.exe manage.py importer_donnees ..\test-data\predistock_donnees_completes.xlsx --dry-run

# Importer : la commande demande « effacer », « ajouter » ou « annuler »
.\venv-django\Scripts\python.exe manage.py importer_donnees ..\test-data\predistock_donnees_completes.xlsx
```

| Option | Effet |
| --- | --- |
| `--mode replace` | Efface les données métier puis importe. Demande de saisir `EFFACER`. |
| `--mode append` | Ajoute seulement. |
| `--dry-run` | Vérifie et prévisualise. |
| `--yes` | Avec `replace`, ne demande pas `EFFACER`. |
| `--user <identifiant>` | Compte auquel rattacher les lignes sans utilisateur connu (par défaut, un administrateur). |

## Voie 2 : l'application

1. Lancer `runserver`, **`qcluster`** (sans lui, l'import reste en attente) et le frontend.
2. Se connecter avec un compte administrateur.
3. **Paramètres → Données → Importer des données complètes**, puis choisir le classeur.
4. Choisir « Effacer les données », « Ajouter les données » ou « Annuler », puis confirmer.

Pendant l'écriture, les autres enregistrements dans l'application attendent puis échouent : évitez de saisir
des données en même temps. Les erreurs sur le contenu du fichier sont affichées en français.

## Ce que font les deux modes

- **Effacer les données** : supprime catalogue, fournisseurs, stock, commandes, ventes, prévisions, alertes et
  anciens imports, puis insère le classeur. **Conservés** : comptes et rôles, paramètres, configuration de l'IA
  et clés, journaux d'audit.
- **Ajouter les données** : rien n'est modifié ni supprimé. Les éléments déjà présents sont ignorés, ainsi que
  tout document touchant un produit existant (pour ne pas compter le stock deux fois). La liste des éléments
  ignorés est affichée, ou téléchargeable en CSV depuis l'application.

Dans les deux cas, si une erreur survient, **rien n'est écrit**.

## Sauvegardes

Avant d'effacer, une sauvegarde est créée. Son nom finit par `-avant-import.zip` et elle **n'est jamais
supprimée automatiquement** : faites le ménage vous-même après des essais répétés. Si les sauvegardes sont
désactivées (`PREDISTOCK_BACKUP_DIR=off`), le mode « effacer » est refusé.

Pour revenir en arrière, **arrêtez `runserver` et `qcluster`**, puis :

```powershell
.\venv-django\Scripts\python.exe manage.py restaurer                        # liste les sauvegardes
.\venv-django\Scripts\python.exe manage.py restaurer "<chemin de l'archive>" --confirm RESTAURER
```

Sur une base de travail, réglez `PREDISTOCK_BACKUP_DIR` sur un dossier d'essai, pour ne pas mêler ses
archives à celles de vos vraies données.

## Réglage du serveur

Depuis l'application, le mode « effacer » suit `FULL_IMPORT_REPLACE_ENABLED` (par défaut : la valeur de
`DEBUG`, donc désactivé en production). La ligne de commande n'est pas concernée par ce réglage.

## Fichiers invalides

| Fichier | Message attendu |
| --- | --- |
| `feuille_manquante.xlsx` | Produits : feuille manquante. |
| `colonne_manquante.xlsx` | Produits, colonne « sku » : colonne manquante. |
| `type_inconnu.xlsx` | Mouvements, colonne « type » : valeur inconnue « TELEPORT ». |
| `quantite_negative.xlsx` | Lignes_vente, colonne « quantite » : la valeur ne peut pas être négative. |
| `date_illisible.xlsx` | Ventes, colonne « date » : date illisible. |
| `doublon.xlsx` | Produits, colonnes « sku » et « nom » : doublon. |
| `erreur_au_milieu.xlsx` | Lignes_vente, colonne « produit » : « SKU-INCONNU » absent de la feuille Produits. |
| `pas_un_excel.xlsx` | Ce fichier n'est pas un classeur Excel. |

## Régénérer les fichiers

```powershell
.\venv-django\Scripts\python.exe scripts\generate_test_data.py
```

| Option | Effet |
| --- | --- |
| `--size small\|normal\|large` | 40, 150 ou 500 produits (par défaut `normal`). |
| `--date AAAA-MM-JJ` | Date de référence ; l'historique s'arrête la veille (par défaut `2026-12-12`). |
| `--seed <nombre>` | Graine (par défaut `1234`). La même graine et la même date donnent le même fichier. |
| `--output-dir <dossier>` | Destination (par défaut `test-data/`). |
| `--no-invalid` | Ne pas régénérer les fichiers invalides. |

Les prévisions portent sur des ventes récentes : si la date de référence est ancienne, régénérez le classeur
avec `--date` à la date du jour.
