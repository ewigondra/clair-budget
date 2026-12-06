from pathlib import Path
import base64
import json

root = Path(__file__).resolve().parent.parent
public = root / 'dist'
output = public / 'server'
output.mkdir(exist_ok=True)
assets = {}
media = {'.png':'image/png','.webmanifest':'application/manifest+json',
    '.mjs':'text/javascript; charset=utf-8','.txt':'text/plain; charset=utf-8'}
for path in public.iterdir():
    if path.suffix not in media:
        continue
    assets['/' + path.name] = [media[path.suffix], base64.b64encode(path.read_bytes()).decode('ascii')]
html = (public / 'index.html').read_text()
client = (root / 'worker' / 'client.js').read_text().replace('</script>', '<\\/script>')
html = html.replace('<script src="/budget-sync.js"></script>', '<script>' + client + '</script>')
server = (root / 'worker' / 'index.mjs').read_text()
(output / 'index.js').write_text('const page = ' + json.dumps(html) + ';\nconst assets = ' +
    json.dumps(assets) + ';\n' + server)
