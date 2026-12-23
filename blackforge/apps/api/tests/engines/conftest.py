import sys
from pathlib import Path

API = str(Path(__file__).resolve().parents[2])
if API not in sys.path:
    sys.path.insert(0, API)
