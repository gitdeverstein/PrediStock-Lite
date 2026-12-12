import os

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.http import FileResponse, HttpResponse
from reportlab.lib import colors
from reportlab.lib.units import inch
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated

from apps.core.filenames import report_filename, stored_path, user_day
from apps.core.models import PDFHistorique, GeneratedReport, SystemSettings
from apps.core.pdf import build_advanced_pdf
from apps.core.utils import StandardResponse
from apps.core.views import GenericCRUDViewSet
from .serializers import PDFHistoriqueSerializer, GeneratedReportSerializer


class PDFHistoriqueViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = PDFHistorique.objects.all()
    serializer_class = PDFHistoriqueSerializer
    permission_classes = [IsAuthenticated]


class GeneratedReportViewSet(GenericCRUDViewSet):
    model = GeneratedReport
    serializer_class = GeneratedReportSerializer
    queryset = GeneratedReport.objects.all()
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return self.queryset.filter(utilisateur=self.request.user)

    def perform_create(self, serializer):
        serializer.save(utilisateur=self.request.user)


class PDFGeneratorViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        if getattr(self, 'action', None) in ('upload_pdf', 'process_pdf_view'):
            from apps.core.throttling import ProcessingThrottle
            return [ProcessingThrottle()]
        return super().get_throttles()

    @action(detail=False, methods=['post'])
    def mouvements_stock(self, request):
        from apps.stock.models import MouvementStock
        qs = MouvementStock.objects.select_related('produit', 'utilisateur').all()
        data = [["Produit", "Quantité", "Date", "Action", "Référence", "Utilisateur"]] + [
            [
                m.produit.name if m.produit else '',
                m.quantity,
                m.date.strftime("%Y-%m-%d") if m.date else '',
                "entrée" if m.movement_type == 'IN' else "sortie",
                m.referrence or '',
                str(m.utilisateur) if m.utilisateur else '',
            ]
            for m in qs
        ]
        infos = {
            "titre": "Mouvements de stock",
            "sous_titre": "Rapport des mouvements.",
            "auteur": request.user.username.upper(),
            "couleur": colors.lightgreen,
            "colWidths": [1.8*inch, 0.8*inch, 0.9*inch, 0.5*inch, 1.5*inch, inch],
        }
        buffer = build_advanced_pdf(data, {**infos, **SystemSettings.pdf_branding()}, style_index=1)
        filename = report_filename(infos['titre'], 'pdf', user_day(request.data.get('date')))
        PDFHistorique.objects.create(utilisateur=request.user, titre=filename)
        return FileResponse(buffer, as_attachment=True, filename=filename)

    @action(detail=False, methods=['post'])
    def dynamic(self, request):
        from apps.stock.models import MouvementStock, Inventaire, HistoriqueInventaire
        from apps.catalogue.models import Product

        table_type = request.data.get('table')
        spec = request.data.get('specific')

        if table_type == "MouvementStock":
            qs = MouvementStock.objects.all().order_by('-date', '-timestamp')
            if spec in ("IN", "OUT"):
                qs = qs.filter(movement_type=spec)
            data = [["Produit", "Quantité", "Date", "Action", "Référence", "Utilisateur", "Notes"]] + [
                [
                    m.produit.name if m.produit else (m.produit_dv.designation if m.produit_dv else ''),
                    m.quantity,
                    m.date.strftime("%Y-%m-%d") if m.date else '',
                    "entrée" if m.movement_type == 'IN' else "sortie",
                    m.referrence or '',
                    str(m.utilisateur) if m.utilisateur else '',
                    m.notes or ''
                ]
                for m in qs
            ]
            infos = {
                "titre": "Mouvements de stock détaillé",
                "sous_titre": f"Rapport des mouvements ({spec or 'Tous'}).",
                "auteur": request.user.username.upper(),
                "couleur": colors.lightgreen,
                "colWidths": [1.5*inch, 0.7*inch, 0.8*inch, 0.5*inch, 1.2*inch, 0.8*inch, 1.5*inch],
            }

        elif table_type == "Inventaire":
            qs = None
            if spec and str(spec).isdigit():
                qs = Inventaire.objects.filter(historique_id=spec).select_related('produit', 'produit__product')

            if not qs or not qs.exists():
                latest_histo = HistoriqueInventaire.objects.first()
                if latest_histo:
                    qs = Inventaire.objects.filter(historique=latest_histo).select_related('produit', 'produit__product')
                else:
                    qs = Inventaire.objects.none()

            data = [["ID", "Produit", "Désignation", "Théorique", "Physique", "Écart"]] + [
                [
                    inv.id,
                    str(inv.produit.product.name) if inv.produit and inv.produit.product else '',
                    inv.produit.designation if inv.produit else '',
                    inv.quantite_theo,
                    inv.quantite_phy,
                    (inv.quantite_phy or 0) - (inv.quantite_theo or 0), # Calcul sécurisé de l'écart
                ]
                for inv in qs
            ]
            infos = {
                "titre": "Inventaire physique des stocks",
                "sous_titre": "Rapport d'écarts d'inventaire.",
                "auteur": request.user.username.upper(),
                "couleur": colors.grey,
                "colWidths": [0.5*inch, 1.8*inch, 1.8*inch, 0.8*inch, 0.8*inch, 0.8*inch],
            }

        elif table_type == "Produits":
            qs = Product.objects.all().select_related('category').order_by('name')

            def get_stock_status_label(current, threshold):
                if current == 0: return "Rupture"
                if threshold <= 0: return "En stock"
                ratio = current / threshold
                if ratio <= 0.25: return "Critique"
                if ratio <= 0.50: return "Stock faible"
                return "En stock"

            data = [["Produit", "Catégorie", "Prix", "Quantité", "Statut"]] + [
                [
                    p.name,
                    p.category.name if p.category else 'Non catégorisé',
                    p.price or 0,
                    p.current_stock,
                    get_stock_status_label(p.current_stock, p.stock_threshold)
                ]
                for p in qs
            ]
            infos = {
                "titre": "Catalogue des Produits",
                "sous_titre": "Exportation complète du catalogue.",
                "auteur": request.user.username.upper(),
                "couleur": colors.lightblue,
                "colWidths": [2.5*inch, 1.5*inch, 1*inch, 1*inch, 1.2*inch],
            }

        else: # Utilisateurs
            User = get_user_model()
            qs = User.objects.all().order_by('last_name', 'first_name')
            data = [["ID", "Nom Prénoms", "Email", "Téléphone", "Département", "Statut"]] + [
                [
                    u.id,
                    f"{(u.last_name or '').upper()} {u.first_name or ''}".strip(),
                    u.email,
                    getattr(u, 'phone', '-'),
                    getattr(u, 'department', 'Predistock'),
                    "Actif" if u.is_active else "Inactif"
                ]
                for u in qs
            ]
            infos = {
                "titre": "Répertoire des Utilisateurs",
                "sous_titre": "Liste administrative du personnel.",
                "auteur": request.user.username.upper(),
                "couleur": colors.orangered,
                "colWidths": [0.5*inch, 1.8*inch, 1.8*inch, 1.2*inch, 1.2*inch, 0.7*inch],
            }

        export_format = request.data.get('format', 'pdf').lower()
        # Le titre affiché à l'écran nomme le fichier ; le contenu du rapport garde le titre du serveur.
        filename = report_filename(
            request.data.get('titre') or infos['titre'],
            'csv' if export_format == 'csv' else 'pdf',
            user_day(request.data.get('date')),
        )

        report_instance = None
        try:
            report_instance = GeneratedReport.objects.create(
                name=str(infos.get('titre', 'Rapport sans titre')).split('.')[0].replace('_', ' '),
                report_type=table_type or "Rapport personnalisé",
                format=export_format.upper(),
                size=f"{((len(data) if data else 0) * 0.5):.1f} KB",
                utilisateur=request.user if request.user.is_authenticated else None,
                status='Terminé'
            )
        except Exception as e:
            print(f"Erreur enregistrement historique: {e}")

        if export_format == 'csv':
            import csv
            from io import StringIO

            # The BOM Excel needs comes from the 'utf-8-sig' encoding below: writing one here too doubled it.
            csv_buffer = StringIO()
            writer = csv.writer(csv_buffer, delimiter=';', quotechar='"', quoting=csv.QUOTE_MINIMAL)
            for row in data:
                clean_row = [str(cell).replace('\n', ' ').strip() if cell is not None else '' for cell in row]
                writer.writerow(clean_row)

            content = csv_buffer.getvalue().encode('utf-8-sig')
            if report_instance:
                report_instance.file.save(stored_path(filename), ContentFile(content), save=True)

            response = HttpResponse(content, content_type='text/csv; charset=utf-8-sig')
            response['Content-Disposition'] = f'attachment; filename="{filename}"'
            return response

        buffer = build_advanced_pdf(data, {**infos, **SystemSettings.pdf_branding()}, style_index=1)
        if report_instance:
            report_instance.file.save(stored_path(filename), ContentFile(buffer.getvalue()), save=True)

        return FileResponse(buffer, as_attachment=True, filename=filename)

    @action(detail=False, methods=['post'], url_path='upload-pdf')
    def upload_pdf(self, request):
        from apps.stock.ocr.workflow import open_inventory
        from apps.core.jobs import create_job
        from rest_framework.exceptions import ValidationError
        file = request.FILES.get('pdf_file')
        history_id = request.data.get('historique_id')
        if not file or not file.name.lower().endswith('.pdf'):
            raise ValidationError('Un document PDF est requis.')
        if file.size > 20 * 1024 * 1024:
            raise ValidationError('Le PDF dépasse 20 Mo.')
        signature = file.read(5)
        file.seek(0)
        if signature != b'%PDF-':
            raise ValidationError('Le contenu du PDF est invalide.')
        history = open_inventory(history_id, request.user.pk)
        path = default_storage.save(os.path.join('pdf_uploads', os.path.basename(file.name)), file)
        job = create_job('ocr', request.user, {'file_path': default_storage.path(path), 'historique_id': history.pk})
        return StandardResponse.render(data={'job_id': str(job.pk)},
            message='Document reçu. Vérifiez les quantités après extraction.', status_code=202)

    @action(detail=False, methods=['post'], url_path='process-pdf', url_name='process-pdf')
    def process_pdf_view(self, request):
        return self.upload_pdf(request)
