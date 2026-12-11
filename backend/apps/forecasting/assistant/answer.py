"""Choix de la réponse : répondre, demander une précision ou guider.

- nom ambigu (plusieurs produits à égalité) ou intentions presque à égalité → précision avec 2 à 3 choix cliquables ;
- intention reconnue → requête et réponse factuelle, avec 2 à 3 suggestions de suite ;
- rien de reconnu → aide avec des formulations proches (le recours à une IA, s'il est activé, se branche ici).
"""
import logging

from django.utils import timezone

from . import llm, queries, responses

MAX_CHOICES = 3
SOURCE = 'PrediStock'
SOURCE_WITH_AI = 'PrediStock + IA'
unknown_log = logging.getLogger('predistock.chat.unknown')


def _payload(kind, text, language, **extra):
    data = {'user_friendly_response': text, 'kind': kind, 'source': None, 'as_of': timezone.now().isoformat(),
            'language': language, 'suggestions': [], 'choices': []}
    data.update(extra)
    if kind != 'facts':
        # Les options figurent aussi dans le texte, pour les clients qui n'affichent pas encore les boutons.
        options = data['choices'] or data['suggestions']
        data['user_friendly_response'] = '\n'.join([text, *(f"• {option['label']}" for option in options)])
    return data


def _entity_choices(u, message):
    """Précision sur un nom : le message d'origine, complété par le nom complet choisi."""
    for kind in ('product', 'supplier', 'category'):
        names = u.ambiguous.get(kind)
        if names:
            base = message.strip().rstrip('?!. ')
            return kind, [{'label': name, 'message': f'{base} ({name})'} for name in names[:MAX_CHOICES]]
    return None, []


def guidance(u, language, understood=True):
    """Aide : exemples de départ, ou formulations proches des intentions entrevues."""
    lang = u.language if u else language
    if understood:
        return _payload('guidance', responses.TEXTS[lang]['guidance'], lang,
                        suggestions=responses.suggestions(responses.STARTERS, lang))
    seen = [intent for intent, _ in (u.alternatives if u else []) if intent in responses.EXAMPLES][:MAX_CHOICES]
    close = (seen + [intent for intent in responses.STARTERS if intent not in seen])[:MAX_CHOICES]
    return _payload('guidance', responses.TEXTS[lang]['not_understood'], lang,
                    suggestions=responses.suggestions(close, lang, u.entities.get('product') if u else None),
                    understood=False)


def _log_unknown(u, outcome):
    """Question non comprise par le moteur local, sans identifiant d'utilisateur : sert à enrichir le vocabulaire."""
    unknown_log.info('language=%s ai=%s question=%s', u.language, outcome, u.text[:200])


def reply(u, message, user, index=None):
    """Données de la réponse (format `data` de l'API). Peut lever DatabaseError."""
    lang = u.language
    if u.intent == 'HELP':
        return guidance(u, lang)
    if not u.intent:
        # Dernier recours : l'IA (si activée) propose une intention, que le moteur local valide puis exécute.
        interpreted, outcome = llm.interpret(message, user, index, lang) if index is not None else (None, 'disabled')
        _log_unknown(u, outcome)
        if interpreted is None:
            return guidance(u, lang, understood=False)
        u = interpreted
    kind, choices = _entity_choices(u, message)
    if choices:
        return _payload('clarification', responses.TEXTS[lang][f'clarify_{kind}'], lang, choices=choices,
                        context={'intent': u.intent, 'product_id': None})
    if u.competing:
        product = u.entities.get('product')
        options = [u.intent] + [intent for intent in u.competing if intent in responses.EXAMPLES]
        return _payload('clarification', responses.TEXTS[lang]['clarify_intent'], lang,
                        choices=responses.suggestions(options[:MAX_CHOICES], lang, product),
                        context={'intent': u.intent, 'product_id': u.ids.get('product')})
    result = queries.run(u, user)
    columns = result.columns
    return _payload(
        'facts', responses.facts(u, result, lang), lang, source=SOURCE_WITH_AI if u.via_llm else SOURCE,
        columns=responses.column_labels(columns, lang), column_keys=columns,
        rows=responses.translate_rows(columns, result.rows, lang), truncated=result.truncated,
        empty_reason=result.empty_reason, link=result.link,
        suggestions=responses.suggestions(responses.FOLLOW_UPS.get(u.intent, ()), lang, u.entities.get('product')),
        context={'product_id': u.ids.get('product'), 'intent': u.intent, 'confidence': u.confidence},
    )
