# Snímky okna (tools/help-shots.js --scenes web/scenes.js --raw <složka>) → výřezy a menší verze pro web.   python web/shots.py <složka>
import sys, os
from PIL import Image
src, here = sys.argv[1], os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, 'img'); os.makedirs(out, exist_ok=True)
CROP = {n: None for n in ('okno', 'local', 'predplatne', 'agenti', 'zmeny', 'git', 'vyuziti')}
for lang in ('cs', 'en'):
    for name, box in CROP.items():
        if not os.path.exists(os.path.join(src, f'{name}.{lang}.dark.png')): continue  # jen to, co je nafocené
        i = Image.open(os.path.join(src, f'{name}.{lang}.dark.png')).convert('RGB'); i = i.crop(box) if box else i
        i.save(os.path.join(out, f'{name}.{lang}.webp'), quality=84, method=6); i.resize((i.width // 2, i.height // 2), Image.LANCZOS).save(os.path.join(out, f'{name}.{lang}.small.webp'), quality=82, method=6)
        print(name, lang, i.size, os.path.getsize(os.path.join(out, f'{name}.{lang}.webp')) // 1024, 'kB')
