from django.dispatch import Signal

# Émis après la création d'un produit par l'API. `catalogue` ne connaît pas ses
# abonnés (ex. `stock`, qui trace le seuil initial), d'où l'absence d'import vers `stock`.
product_created = Signal()  # arguments : product, user, threshold

# Demandes de niveau de stock émises par les sérialiseurs / l'import quand `current_stock`
# (produit) ou `nombre` (variante) est fourni : `stock` les transforme en mouvements
# (IN « stock initial », ADJUSTMENT, ALLOCATION) au lieu d'écrire le niveau directement.
product_stock_level_set = Signal()  # arguments : product, quantity, user, initial
variant_stock_level_set = Signal()  # arguments : variant, quantity, user
