from django.db import migrations, models
from django.utils import timezone


def to_assignments(apps, schema_editor):
    """Le modèle unique déjà choisi devient le modèle du chat, et celui de l'OCR s'il lisait les images."""
    LLMConfig = apps.get_model('core', 'LLMConfig')
    for config in LLMConfig.objects.all():
        now = timezone.now().isoformat()
        assignments = {}
        if config.selected_model:
            assignments['chat'] = {'model': config.selected_model, 'at': now, 'by': None}
            chosen = next((m for m in config.detected_models if m.get('id') == config.selected_model), None)
            if chosen and chosen.get('vision') is True:
                assignments['ocr'] = {'model': config.selected_model, 'at': now, 'by': None}
        config.assignments = assignments
        config.lost_features = ['chat'] if config.selection_lost else []
        config.save(update_fields=['assignments', 'lost_features'])


def to_selected_model(apps, schema_editor):
    LLMConfig = apps.get_model('core', 'LLMConfig')
    for config in LLMConfig.objects.all():
        chat = (config.assignments or {}).get('chat')
        config.selected_model = chat.get('model', '') if isinstance(chat, dict) else ''
        config.selection_lost = bool(config.lost_features)
        config.save(update_fields=['selected_model', 'selection_lost'])


class Migration(migrations.Migration):
    dependencies = [('core', '0010_llm_vision_probes')]

    operations = [
        migrations.AddField(model_name='llmconfig', name='assignments',
                            field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name='llmconfig', name='lost_features',
                            field=models.JSONField(blank=True, default=list)),
        migrations.RunPython(to_assignments, to_selected_model),
        migrations.RemoveField(model_name='llmconfig', name='selected_model'),
        migrations.RemoveField(model_name='llmconfig', name='selection_lost'),
    ]
