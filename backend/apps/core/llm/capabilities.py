"""Capacité « lecture d'images » des modèles : trois états (`yes`, `no`, `unknown`) et la source de l'information.

Sources, par ordre de priorité :
1. `api`   : le fournisseur déclare la capacité dans sa liste de modèles. Confirmé dans la documentation pour Anthropic
             (`capabilities.image_input.supported`) ; probable pour Mistral (`capabilities.vision`, forme non confirmée) ;
             absent de la liste de Gemini et d'OpenAI (consulté le 2026-12-12).
2. `probe` : résultat du test de lecture d'une image générée localement, déclenché par l'administrateur.
3. `table` : motifs de noms ci-dessous, repli quand ni l'API ni un test ne répondent.

La table est une connaissance de familles de modèles, pas une mesure : elle n'a pas pu être confirmée par l'API de
Gemini ni d'OpenAI. Dernière mise à jour : 2026-12-12. Elle reste volontairement prudente : un modèle qui ne correspond à
aucun motif est `unknown`, et `unknown` n'ouvre jamais l'OCR. Un motif `False` ne sert qu'à des familles connues pour ne
pas lire les images ; un test réel peut toujours le corriger.
"""
import re

YES, NO, UNKNOWN = 'yes', 'no', 'unknown'

# (motif, lit les images). Le premier motif qui correspond l'emporte ; le nom est comparé en minuscules.
TABLE = {
    'gemini': [(r'^gemini-', True)],
    'anthropic': [(r'^claude-(2|instant)', False), (r'^claude-', True)],
    'mistral': [(r'^pixtral', True), (r'^mistral-(large-2512|medium-2508|small-2506)$', True)],
    'openai': [(r'^gpt-3\.5', False), (r'^o[13]-mini', False), (r'^gpt-4(-\d{4}|-32k.*)?$', False),
               (r'^(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|gpt-5|o3|o4)', True)],
}
_COMPILED = {provider: [(re.compile(pattern), value) for pattern, value in rules] for provider, rules in TABLE.items()}


def table_vision(provider_id, model_id):
    """True / False selon la table, None si le nom n'y figure pas."""
    for pattern, value in _COMPILED.get(provider_id, ()):
        if pattern.search(str(model_id).lower()):
            return value
    return None


def _state(value):
    return YES if value is True else NO if value is False else UNKNOWN


def supports_vision(provider_id, model, probes=None):
    """`{'state': yes|no|unknown, 'source': api|probe|table|None}` pour un modèle détecté.

    `model` : dictionnaire de la liste détectée (`id`, `vision`, `vision_source`). Un modèle enregistré avant l'ajout de
    `vision_source` est traité comme venant de la table : un test réel peut alors le corriger.
    """
    declared = model.get('vision')
    source = model.get('vision_source') or 'table'
    if source == 'api' and isinstance(declared, bool):
        return {'state': _state(declared), 'source': 'api'}
    probe = (probes or {}).get(model.get('id'))
    if isinstance(probe, dict) and probe.get('state') in (YES, NO):
        return {'state': probe['state'], 'source': 'probe'}
    if isinstance(declared, bool):
        return {'state': _state(declared), 'source': 'table'}
    return {'state': UNKNOWN, 'source': None}
