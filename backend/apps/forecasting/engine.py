"""Numerical forecasting: typed daily flows, chronological validation and run provenance."""
from datetime import timedelta
from decimal import Decimal
import copy
import numpy as np
import pandas as pd
from django.db import transaction
from django.utils import timezone
from django.db.models import Sum
from sklearn.linear_model import LinearRegression, Ridge
from xgboost import XGBRegressor
from lightgbm import LGBMRegressor
from apps.catalogue.models import Product
from apps.stock.models import MouvementStock
from .models import ForecastRun, Modele, Prediction, Recommandation

MODELES_ML = {
    'RegressionLineaire': LinearRegression(), 'Ridge': Ridge(),
    'XGBoost': XGBRegressor(n_estimators=60, max_depth=3, n_jobs=1, random_state=0),
    'LightGBM': LGBMRegressor(n_estimators=60, max_depth=3, n_jobs=1, random_state=0, verbosity=-1),
}
FEATURES = ['jour_semaine', 'mois', 'lag_1', 'lag_7', 'lag_30', 'rolling_7', 'rolling_30']

def build_features(historique_df, horizon=30):
    df = historique_df.copy().sort_values('date')
    df['qty'] = pd.to_numeric(df['qty'], errors='raise').astype('float64')
    if not np.isfinite(df['qty']).all() or (df['qty'] < 0).any():
        raise ValueError('Historique numérique invalide.')
    for lag in (1, 7, 30): df[f'lag_{lag}'] = df['qty'].shift(lag)
    for window in (7, 30): df[f'rolling_{window}'] = df['qty'].shift(1).rolling(window).mean()
    df = df.dropna(subset=FEATURES + ['qty'])
    return df[FEATURES].to_numpy(dtype='float64'), df['qty'].to_numpy(dtype='float64'), df, FEATURES

def metrics(y, predicted):
    y, predicted = np.asarray(y, dtype=float), np.asarray(predicted, dtype=float)
    error = y - predicted
    rmse = float(np.sqrt(np.mean(error ** 2)))
    valid = y > 0
    return {'mae': float(np.mean(np.abs(error))), 'rmse': rmse,
            'mape': float(np.mean(np.abs(error[valid] / y[valid])) * 100) if valid.any() else 0.0,
            'score': 1 / (1 + rmse)}

def evaluer_modele(model, X, y):
    X, y = np.asarray(X, dtype=float), np.asarray(y, dtype=float)
    if len(X) < 10: raise ValueError('Historique insuffisant pour une évaluation.')
    split = int(len(X) * .8)
    model.fit(X[:split], y[:split])
    return metrics(y[split:], np.maximum(model.predict(X[split:]), 0))

def recursive_predict(model, quantities, start, horizon):
    values = [float(value) for value in quantities]
    result = []
    for offset in range(horizon):
        day = start + timedelta(days=offset)
        row = [day.weekday(), day.month, values[-1], values[-7], values[-30],
               float(np.mean(values[-7:])), float(np.mean(values[-30:]))]
        prediction = max(0.0, float(model.predict(np.asarray([row], dtype=float))[0]))
        if not np.isfinite(prediction): raise ValueError('Prédiction non finie.')
        result.append(prediction); values.append(prediction)
    return np.asarray(result, dtype=float)

def daily_history(product, today):
    start = today - timedelta(days=180)
    rows = MouvementStock.objects.filter(produit=product, date__gte=start,
        date__lt=today, movement_type__in=['IN', 'OUT'], annule__isnull=True,
        annulation__isnull=True).values('date', 'movement_type').annotate(total=Sum('quantity'))
    rows = list(rows)
    if not rows:
        raise ValueError('Aucun historique d’entrée ou de sortie exploitable sur les 180 derniers jours.')
    incoming, outgoing = {}, {}
    for row in rows:
        target = incoming if row['movement_type'] == 'IN' else outgoing
        target[row['date']] = float(row['total'])
    days = pd.date_range(start, today - timedelta(days=1))
    frame = pd.DataFrame({'date': days, 'jour_semaine': days.dayofweek, 'mois': days.month,
        'qty_entree': [incoming.get(d.date(), 0.) for d in days],
        'qty': [outgoing.get(d.date(), 0.) for d in days]})
    return frame

def project_stock(initial, incoming, outgoing):
    stock = float(initial); result = []
    for added, removed in zip(incoming, outgoing):
        stock = max(0., stock + float(added) - float(removed)); result.append(round(stock, 2))
    return result

def run_forecast(params=None, user_id=None):
    params = params or {}; horizon = int(params.get('horizon', 30))
    if not 1 <= horizon <= 365: raise ValueError('Horizon compris entre 1 et 365 jours requis.')
    today = timezone.localdate(); start = today + timedelta(days=1)
    run = ForecastRun.objects.create(horizon=horizon)
    errors = []; completed = 0; prediction_count = 0
    products = Product.objects.filter(is_active=True)
    for product in products:
        try:
            frame = daily_history(product, today)
            holdout = min(horizon, 30)
            train = frame.iloc[:-holdout]
            X, y, _, _ = build_features(train)
            evaluated = {}
            for name, template in MODELES_ML.items():
                model = copy.deepcopy(template); model.fit(X, y)
                predicted = recursive_predict(model, train['qty'], frame.iloc[-holdout]['date'].date(), holdout)
                evaluated[name] = metrics(frame['qty'].iloc[-holdout:], predicted)
            best = max(evaluated, key=lambda name: evaluated[name]['score'])
            model = copy.deepcopy(MODELES_ML[best]); X, y, _, _ = build_features(frame); model.fit(X, y)
            outgoing = recursive_predict(model, frame['qty'], today, horizon + 1)[1:]
            entry = frame.copy(); entry['qty'] = entry['qty_entree']
            X_entry, y_entry, _, _ = build_features(entry)
            entry_model = LinearRegression().fit(X_entry, y_entry)
            incoming = recursive_predict(entry_model, entry['qty'], today, horizon + 1)[1:]
            stocks = project_stock(product.current_stock, incoming, outgoing)
            with transaction.atomic():
                for name, values in evaluated.items():
                    Modele.objects.create(product=product, run=run, nom_modele=name,
                        periode_evaluation=holdout, evaluation_start=frame.iloc[-holdout]['date'].date(),
                        evaluation_end=frame.iloc[-1]['date'].date(), **values)
                for index, stock in enumerate(stocks):
                    Prediction.objects.update_or_create(product=product, date_prediction=start + timedelta(days=index),
                        defaults={'run': run, 'stock_prevu': stock, 'import_qty': round(float(incoming[index]), 2),
                                  'export_qty': round(float(outgoing[index]), 2), 'rupture': stock <= 0,
                                  'horizon': index + 1, 'modele_utilise': best})
                shortage = next((i for i, stock in enumerate(stocks) if stock <= float(product.stock_threshold)), None)
                if shortage is not None:
                    Recommandation.objects.update_or_create(product=product, date_prediction=start + timedelta(days=shortage),
                        defaults={'type_recommandation': 'import', 'priority': 'HAUTE' if shortage < 7 else 'MOYENNE',
                                  'quantite_suggeree': max(1, int(np.ceil(sum(outgoing[:min(30, horizon)])))),
                                  'raisonnement': f'Projection issue de l’exécution {run.pk}, sous seuil à J+{shortage + 1}.'})
            completed += 1; prediction_count += horizon
        except Exception as error:
            errors.append({'product_id': product.pk, 'error': str(error)})
    run.status = 'DONE' if not errors else ('PARTIAL' if completed else 'FAILED')
    run.errors = errors; run.product_count = completed; run.completed_at = timezone.now()
    run.save(update_fields=['status', 'errors', 'product_count', 'completed_at'])
    return {'run_id': str(run.pk), 'status': run.status, 'products': completed,
            'predictions': prediction_count, 'errors': errors, 'message': 'Prévision terminée.' if not errors else 'Prévision incomplète.'}
