import os, re, json, logging
from difflib import get_close_matches
logger = logging.getLogger(__name__)

HEADER_WORDS = {
    "produit", "produits", "qte", "qté", "quantite", "quantité",
    "désignation", "designation", "théo", "theo", "phy", "écart", "ecart",
    "inventaire", "id"
}

FUZZY_MATCH_CUTOFF = 0.55

VISION_PROMPT = """Tu analyses une image d'inventaire manuscrit ou scanné.
Extrais TOUTES les lignes produit visibles et retourne un JSON strict, sans texte autour, sans markdown.

Format attendu :
[{"produit": "NomDuProduit", "qte": 5}, ...]

Règles :
- Ignore les en-têtes (Produits, Qté, Quantité, Inventaire, Désignation, etc.)
- Si tu vois un ID en début de ligne, ajoute "id": N dans l'objet
- Si tu vois une désignation distincte du nom produit, ajoute "designation": "..."
- Pour la quantité, prends la valeur physique (colonne Phy ou la seule colonne numérique)
- Si une valeur est illisible, mets null
- Réponds UNIQUEMENT avec le tableau JSON, rien d'autre"""


def _parse_vision_json(raw: str) -> list:
    """
    Parse la réponse JSON brute d'un modèle Vision.
    Gère les cas où le modèle retourne plusieurs blocs JSON ou des backticks résiduels.
    Stratégie : extraire le PREMIER tableau JSON valide trouvé dans la réponse.
    """
    raw = raw.strip()
    candidates = []

    # 1. Blocs ```json...``` ou ```...```
    for block in re.findall(r"```(?:json)?\s*([\s\S]*?)```", raw):
        block = block.strip()
        if block.startswith("["):
            candidates.append(block)

    # 2. Texte brut sans backticks
    raw_clean = re.sub(r"```(?:json)?[\s\S]*?```", "", raw).strip()
    if raw_clean.startswith("["):
        candidates.append(raw_clean)

    # 3. Premier tableau JSON valide par comptage de brackets
    start = raw.find("[")
    if start != -1:
        depth, end = 0, -1
        for i, ch in enumerate(raw[start:], start):
            if ch == "[":
                depth += 1
            elif ch == "]":
                depth -= 1
                if depth == 0:
                    end = i
                    break
        if end != -1:
            candidates.append(raw[start:end + 1])

    items = None
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, list):
                items = parsed
                break
        except json.JSONDecodeError:
            continue

    if items is None:
        logger.error("Réponse Vision JSON invalide.")
        return []

    results = []
    for item in items:
        produit = str(item.get("produit") or "").strip()
        if not produit:
            continue

        qte_raw = item.get("qte")
        if qte_raw is None:
            logger.warning(f"Quantité null pour '{produit}', ignoré.")
            continue
        try:
            qte = float(str(qte_raw).replace(",", ".").strip())
        except (ValueError, TypeError):
            logger.warning(f"Quantité illisible '{qte_raw}' pour '{produit}', ignoré.")
            continue

        inv_id = item.get("id")
        try:
            inv_id = int(inv_id) if inv_id is not None else None
        except (ValueError, TypeError):
            inv_id = None

        results.append({
            "id_inventaire": inv_id,
            "produit_mere":  produit,
            "designation":   str(item.get("designation") or "").strip(),
            "qte_physique":  qte,
        })

    return results


def process_pdf(pdf_input):
    """
    Lit un PDF d'inventaire et extrait les quantités physiques.

    Stratégie :
      1. Extraction texte directe (PDF numérique) — sans API, instantané
      2. Vision IA (scan / manuscrit) — fournisseur OCR configuré
    """
    from .providers import _ocr_page_vision
    try:
        import fitz
        from io import BytesIO
        from django.core.files.uploadedfile import InMemoryUploadedFile

        if isinstance(pdf_input, str):
            with open(pdf_input, "rb") as f:
                pdf_bytes = f.read()
        elif isinstance(pdf_input, InMemoryUploadedFile):
            pdf_bytes = pdf_input.read()
        else:
            pdf_bytes = pdf_input.read()

        doc     = fitz.open(stream=BytesIO(pdf_bytes), filetype="pdf")
        results = []

        # ── 1. Extraction texte (PDF numérique) ───────────────────────────
        all_words = []
        for page in doc:
            all_words.extend(page.get_text("words"))

        if all_words:
            rows_by_y = {}
            for w in all_words:
                x0, y0, x1, y1, word = w[0], w[1], w[2], w[3], w[4]
                y_key = round(y0 / 5) * 5
                rows_by_y.setdefault(y_key, []).append((x0, word))

            for y_key in sorted(rows_by_y.keys()):
                cells = [w for _, w in sorted(rows_by_y[y_key], key=lambda x: x[0])]
                if cells and cells[0].strip().lower() in HEADER_WORDS:
                    continue

                # Format complet : [ID, Produit, Désignation, Théo, Phy, Écart]
                if len(cells) >= 5 and cells[0].isdigit():
                    try:
                        inv_id = int(cells[0])
                        last3  = cells[-3:]
                        if all(
                            re.match(r"^-?\d+$", c.replace(",", ".").split(".")[0])
                            for c in last3
                        ):
                            middle = cells[1:-3]
                            results.append({
                                "id_inventaire": inv_id,
                                "produit_mere":  middle[0] if middle else "",
                                "designation":   " ".join(middle[1:]) if len(middle) > 1 else "",
                                "qte_physique":  float(last3[1].replace(",", ".").strip() or "0"),
                            })
                    except (ValueError, IndexError):
                        pass
                elif len(cells) >= 2:
                    produit = cells[0].strip()
                    qte_raw = _clean_quantity(cells[-1].strip())
                    if produit and qte_raw:
                        results.append({
                            "id_inventaire": None,
                            "produit_mere":  produit,
                            "designation":   "",
                            "qte_physique":  float(qte_raw.replace(",", ".").strip() or "0"),
                        })

        if results:
            doc.close()
            logger.info(f"Extraction texte directe : {len(results)} ligne(s).")
            return results

        # ── 2. Vision IA (scan / manuscrit) ──────────────────────────────
        logger.info("Pas de texte extractible — démarrage de l’OCR par image.")

        for page_num in range(doc.page_count):
            page      = doc.load_page(page_num)
            pix       = page.get_pixmap(dpi=300)
            img_bytes = pix.tobytes("png")

            try:
                page_results = _ocr_page_vision(img_bytes, media_type="image/png")
                results.extend(page_results)
                logger.info(f"Page {page_num + 1} — {len(page_results)} ligne(s).")
            except Exception as e:
                logger.error(f"Page {page_num + 1} — Vision IA échouée : {e}")

        doc.close()
        return results

    except ImportError as e:
        logger.error(f"Dépendance manquante : {e}")
        return []
    except Exception as e:
        logger.error(f"Erreur process_pdf : {e}", exc_info=True)
        return []


def _clean_quantity(text: str):
    cleaned = re.sub(r"[^0-9.,]", "", text)
    return cleaned if cleaned else None


def _cleanup(file_path: str):
    try:
        if file_path and os.path.exists(file_path):
            os.remove(file_path)
    except Exception as e:
        logger.warning(f"Impossible de supprimer {file_path} : {e}")

