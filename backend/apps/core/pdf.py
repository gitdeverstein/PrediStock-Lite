"""Construction de PDF tabulaires (ReportLab). Aucun accès aux modèles : base technique partagée."""
from datetime import date
from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

TABLE_STYLES = [
    TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.grey),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 10),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
        ('BACKGROUND', (0, 1), (-1, -1), colors.whitesmoke),
        ('GRID', (0, 0), (-1, -1), 1, colors.black),
    ]),
    TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.grey),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 8),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
        ('BACKGROUND', (0, 1), (-1, -1), colors.whitesmoke),
        ('GRID', (0, 0), (-1, -1), 1, colors.black),
    ]),
]


def build_advanced_pdf(data, infos=None, style_index=0):
    """Retourne un `BytesIO` positionné au début contenant le PDF du tableau `data`."""
    if infos is None:
        infos = {}
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter)
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(
        name='CustomCenter', parent=styles['Normal'],
        fontSize=13, alignment=TA_CENTER, textColor=colors.gray
    ))
    styles.add(ParagraphStyle(
        name='StyleTete', parent=styles['Normal'],
        fontSize=10, alignment=TA_LEFT, textColor=colors.black
    ))

    elements = [
        Paragraph("Rapports", styles['title']),
        Spacer(1, 0.2 * inch),
        Paragraph(infos.get('titre', 'Rapport'), styles['CustomCenter']),
        Spacer(1, 0.2 * inch),
    ]

    header_data = [
        # Nom saisi dans Paramètres : échappé, car `Paragraph` interprète le balisage.
        [Paragraph(escape(infos.get('entreprise') or 'PrediStock'), styles['StyleTete'])],
        [Paragraph(date.today().strftime('%Y-%m-%d'), styles['StyleTete'])],
        [Paragraph(infos.get('sous_titre', ''), styles['StyleTete'])],
        [Paragraph(f"Auteur : {infos.get('auteur', 'Predistock')}", styles['StyleTete'])],
    ]
    header_table = Table(header_data, colWidths=[doc.width], hAlign='LEFT')
    header_table.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1, colors.black),
        ('BACKGROUND', (0, 0), (-1, 0), infos.get('couleur', colors.lightblue)),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
    ]))
    elements += [header_table, Spacer(1, 0.3 * inch)]

    col_widths = infos.get('colWidths')
    table = Table(data, colWidths=col_widths) if col_widths else Table(data)
    table.setStyle(TABLE_STYLES[style_index])
    elements.append(table)

    systeme = infos.get('systeme') or ''

    def _footer(canvas_obj, doc_obj):
        canvas_obj.saveState()
        canvas_obj.setFont("Helvetica", 9)
        canvas_obj.setFillColor(colors.grey)
        canvas_obj.drawCentredString(
            doc.leftMargin + doc.width / 2, 0.5 * inch,
            f"{systeme} -- Page {doc_obj.page}" if systeme else f"--Page {doc_obj.page}--"
        )
        canvas_obj.restoreState()

    doc.build(elements, onFirstPage=_footer, onLaterPages=_footer)
    buffer.seek(0)
    return buffer
