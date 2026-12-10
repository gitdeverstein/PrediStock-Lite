"""Compatibility launcher: dry run unless explicit maintenance arguments are supplied."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
from django.core.management import execute_from_command_line
if __name__ == '__main__':
    execute_from_command_line([sys.argv[0], 'purge_transactions', *sys.argv[1:]])
