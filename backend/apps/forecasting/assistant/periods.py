"""Codes de période (this_month, last_7_days, next_10_days, month:3…) → bornes de dates incluses."""
import re
from datetime import date, timedelta


def _month_bounds(year, month):
    start = date(year, month, 1)
    following = (start.replace(day=28) + timedelta(days=4)).replace(day=1)
    return start, following - timedelta(days=1)


def bounds(code, today):
    """(début, fin) inclus, ou None si le code est inconnu. Un mois cité seul est celui de l'année en cours,
    ou de l'année précédente s'il n'a pas encore commencé (« ventes de décembre » en mars)."""
    if not code:
        return None
    monday = today - timedelta(days=today.weekday())
    fixed = {
        'today': (today, today),
        'yesterday': (today - timedelta(days=1),) * 2,
        'tomorrow': (today + timedelta(days=1),) * 2,
        'this_week': (monday, monday + timedelta(days=6)),
        'last_week': (monday - timedelta(days=7), monday - timedelta(days=1)),
        'next_week': (monday + timedelta(days=7), monday + timedelta(days=13)),
        'since_monday': (monday, today),
        'this_month': _month_bounds(today.year, today.month),
        'last_month': _month_bounds(*((today.year, today.month - 1) if today.month > 1 else (today.year - 1, 12))),
        'this_year': (today.replace(month=1, day=1), today.replace(month=12, day=31)),
    }
    if code in fixed:
        return fixed[code]
    m = re.fullmatch(r'last_(\d+)_days', code)
    if m:
        return today - timedelta(days=int(m.group(1)) - 1), today
    m = re.fullmatch(r'next_(\d+)_days', code)
    if m:
        return today, today + timedelta(days=int(m.group(1)))
    m = re.fullmatch(r'month:(\d{1,2})', code)
    if m and 1 <= int(m.group(1)) <= 12:
        month = int(m.group(1))
        return _month_bounds(today.year if month <= today.month else today.year - 1, month)
    return None
