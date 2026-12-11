"""Assistant de données PrediStock : comprend une question et y répond depuis la base, sans service externe.

  normalize  → texte comparable (accents, synonymes, nombres en lettres)
  entities   → produits, fournisseurs, catégories, périodes, nombres
  intents    → intentions classées par score
  context    → questions de suivi
  queries    → une requête ORM par intention (documents via apps.core.access)
  responses  → texte de la réponse
"""
from .understanding import NameIndex, Understanding, understand

__all__ = ['NameIndex', 'Understanding', 'understand']
