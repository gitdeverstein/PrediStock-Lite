"""Arithmétique du stock : les décimaux passent par des flottants SQLite, sans dérive admise."""
from decimal import Decimal

from django.db import connection
from django.test import TestCase
from rest_framework.exceptions import ValidationError

from apps.catalogue.models import Product, ProduitDv

from .services import allocate_stock, record_movement


class DecimalStockTests(TestCase):
    def setUp(self):
        self.product = Product.objects.create(name='Riz au détail', sku='DEC', price=1, current_stock=Decimal('0.3'))

    def take(self, quantity, variant=None):
        record_movement(produit=self.product, produit_dv=variant, movement_type='OUT', quantity=Decimal(quantity))

    def stock(self):
        return Product.objects.get(pk=self.product.pk).current_stock

    def test_stock_can_be_emptied_by_tenths(self):
        for _ in range(3):  # 0,3 - 0,1 - 0,1 vaut 0,09999999999999998 en flottant
            self.take('0.1')
        self.assertEqual(self.stock(), 0)
        with self.assertRaises(ValidationError):
            self.take('0.01')

    def test_stock_already_drifted_in_the_database_can_still_be_emptied(self):
        # SQL direct : l'ORM arrondirait la valeur à l'écriture.
        with connection.cursor() as cursor:
            cursor.execute('UPDATE catalogue_product SET current_stock = 0.09999999999999998 WHERE id = %s',
                           [self.product.pk])
        self.take('0.1')
        self.assertEqual(self.stock(), 0)

    def test_variant_stock_can_be_emptied_by_tenths(self):
        variant = ProduitDv.objects.create(product=self.product, designation='Sac', nombre=0)
        allocate_stock(self.product, variant, Decimal('0.3'))
        for _ in range(3):
            self.take('0.1', variant)
        self.assertEqual(ProduitDv.objects.get(pk=variant.pk).nombre, 0)
        self.assertEqual(self.stock(), 0)

    def test_entries_do_not_accumulate_drift(self):
        for _ in range(7):
            record_movement(produit=self.product, movement_type='IN', quantity=Decimal('0.1'))
        self.take('1.0')
        self.assertEqual(self.stock(), 0)
