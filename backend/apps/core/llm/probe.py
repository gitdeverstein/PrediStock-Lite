"""Test de lecture d'image : une petite image générée localement, un code aléatoire à relire.

Le code est tiré au hasard à chaque test : un modèle qui ne voit pas l'image ne peut pas le deviner. Aucun fichier
externe n'est utilisé (Pillow dessine le texte). Le contenu de l'image et la réponse ne sont jamais conservés.
"""
import io
import re
import secrets

from PIL import Image, ImageDraw, ImageFont

PROBE_PROMPT = ("Lis le texte écrit sur cette image et réponds uniquement avec ce texte, sans commentaire.")
IMAGE_SIZE = (420, 140)


def _font():
    try:
        return ImageFont.load_default(size=64)
    except (TypeError, OSError):  # Pillow sans FreeType : police bitmap minuscule, le test reste possible mais moins lisible
        return ImageFont.load_default()


def make_probe_image():
    """`(octets PNG, code)` : le code est six chiffres, écrits en noir sur fond blanc."""
    code = str(secrets.randbelow(900000) + 100000)
    image = Image.new('RGB', IMAGE_SIZE, 'white')
    draw = ImageDraw.Draw(image)
    text = f'REF {code}'
    left, top, right, bottom = draw.textbbox((0, 0), text, font=_font())
    draw.text(((IMAGE_SIZE[0] - (right - left)) / 2 - left, (IMAGE_SIZE[1] - (bottom - top)) / 2 - top), text,
              fill='black', font=_font())
    buffer = io.BytesIO()
    image.save(buffer, format='PNG', optimize=True)
    return buffer.getvalue(), code


def answer_matches(answer, code):
    """Vrai si la réponse contient le code (les autres caractères sont ignorés)."""
    return code in re.sub(r'\D', '', answer or '')
