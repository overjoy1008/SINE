"""Fetch pack covers from each local pack's public page; keep source provenance."""
import concurrent.futures
import hashlib
import html
import json
import re
import urllib.request
import time
import subprocess
from pathlib import Path

ROOT = Path('../splice-samples')
OUT = Path('dist/pack-covers')
OUT.mkdir(exist_ok=True)

def fetch(url):
    return subprocess.check_output(['curl', '--fail', '-L', '-sS', '--max-time', '40', url])

def collect(folder):
    metadata = next(folder.glob('*.json'), None)
    if not metadata:
        return {'folder': folder.name, 'error': 'No metadata'}
    meta = json.loads(metadata.read_text())
    url = meta.get('pack_url')
    try:
        page = fetch(url).decode('utf-8')
        match = re.search(r'<meta\s+property="og:image"\s+content="([^"]+)"', page)
        if not match:
            raise ValueError('No pack image in page')
        image_url = html.unescape(match.group(1))
        image = fetch(image_url)
        name = hashlib.sha256(url.encode()).hexdigest()[:16] + '.jpg'
        (OUT / name).write_bytes(image)
        return {'folder': folder.name, 'name': meta.get('pack'), 'url': url,
                'image': 'pack-covers/' + name, 'image_source': image_url}
    except Exception as error:
        return {'folder': folder.name, 'url': url, 'error': str(error)}

folders = sorted(p for p in ROOT.iterdir() if p.is_dir())
existing_path = Path('dist/pack-covers.json')
existing = {row['folder']: row for row in json.loads(existing_path.read_text())} if existing_path.exists() else {}
rows = []
for folder in folders:
    row = existing.get(folder.name)
    if not row or 'image' not in row:
        time.sleep(4)
        row = collect(folder)
    rows.append(row)
    existing_path.write_text(json.dumps(rows + [r for k, r in existing.items() if k not in {x['folder'] for x in rows}], ensure_ascii=False, indent=2))
Path('dist/pack-covers.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2))
print(json.dumps({'packs': len(rows), 'downloaded': sum('image' in row for row in rows),
                  'errors': [row for row in rows if 'error' in row]}, ensure_ascii=False))
