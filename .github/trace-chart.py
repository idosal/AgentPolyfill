"""Report renderer diagnostics only from this isolated synthetic host."""
import importlib.util
import re
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('published', here / 'check-apps.py')
published = importlib.util.module_from_spec(spec)
spec.loader.exec_module(published)

def examine(root):
    path = root / 'host.log'
    if not path.exists():
        return
    trace = path.read_text(errors='replace').splitlines()
    print('Apps diagnostics in the clean test profile:', flush=True)
    relevant = re.compile(r'mcp-apps-cli|apps-claims|\.claim\.json|hook.*failed|permission denied|\.spawn \(chart-owner|tool\.call .*chart-owner|/proc/\d+/cmdline|claim rejected',re.I)
    for line in [l for l in trace if relevant.search(l)][-80:]:
        print(line[:500])
    for claim in (root / 'config/plugins/apps-claims').glob('*.claim.json'):
        print('claim',claim.name,claim.read_text()[:500])

with TemporaryDirectory(prefix='ap-',dir='/tmp') as temp:
    root = Path(temp)
    try:
        published.render(root)
    finally:
        examine(root)
