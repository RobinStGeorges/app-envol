"""Images d'aperçu des menus (cartes et oiseaux) → public/apercus/*.webp

Prérequis : serveur de dev lancé (npm run dev), Python avec playwright et pillow, Chrome installé.
Usage : python scripts/apercus.py [cartes|oiseaux] [ids…]

- Cartes : capture du jeu (graphismes réalistes) depuis le point de départ, oiseau masqué, en hauteur.
- Oiseaux : page de dev apercu.html (oiseau seul, ailes ouvertes, fond transparent).
"""
import asyncio
import io
import os
import sys

from PIL import Image
from playwright.async_api import async_playwright

BASE = os.environ.get('ENVOL_URL', 'http://127.0.0.1:5183/envol/')
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'apercus')
CHROME = os.environ.get('CHROME')  # chemin de Chrome si Playwright n'a pas son propre navigateur

DECORS = ['maison', 'parc', 'foret', 'montagne', 'mer', 'canyon', 'nuit']
BIRDS = ['colibri', 'mesange', 'rougegorge', 'hirondelle', 'pie', 'hulotte', 'buse', 'gypaete', 'robin', 'justine']
# Point de vue de chaque carte : hauteur au-dessus du sol (m), orientation (rad, None = celle du départ), décalage.
VUES = {
    'maison': dict(above=11, yaw=None, dx=-1, dz=-7),
    'parc': dict(above=9, yaw=0.35, dx=0, dz=0),
    'foret': dict(above=5, yaw=0.3, dx=30, dz=-20),
    'montagne': dict(above=22, yaw=2.2, dx=0, dz=0),
    'mer': dict(above=7, yaw=2.5, dx=0, dz=0),
    'nuit': dict(above=8, yaw=0.9, dx=0, dz=0),
    'canyon': dict(above=16, yaw=0.0, dx=0, dz=14),
}


def save_webp(png: bytes, name: str, size):
    im = Image.open(io.BytesIO(png))
    im.thumbnail(size, Image.LANCZOS)
    path = os.path.join(OUT, name + '.webp')
    im.save(path, 'WEBP', quality=80, method=6)
    print(name, im.size, os.path.getsize(path) // 1024, 'Ko')


async def cartes(browser, ids):
    pg = await browser.new_page(viewport={'width': 960, 'height': 600})
    for d in ids:
        v = VUES[d]
        await pg.goto(BASE + 'sandbox.html')
        await pg.evaluate("""d => localStorage.setItem('envol:settings', JSON.stringify(
            {bird: 'mesange', decor: d, graphics: 'realiste', camera: {fov: 8, distance: 1}}))""", d)
        await pg.goto(BASE + 'sandbox.html#/vol')
        await pg.reload()
        await pg.wait_for_function("!document.querySelector('.loading') && window.__envol && window.__envolBird", timeout=300000)
        await pg.add_style_tag(content='.hud, .mode-hint, .slow, .rotate { display: none !important; }')
        await pg.evaluate("""v => {
            window.__envolBird.visible = false;
            const s = window.__envol();
            const yaw = v.yaw === null ? s.yaw : v.yaw;
            window.__envol({ x: s.x + v.dx, z: s.z + v.dz, y: s.y - (s.y - 0) + 0, yaw, pitch: -0.05, speed: 0.01, mode: 'hover' });
        }""", v)
        # Hauteur : au-dessus du sol au point de vue (on monte jusqu'à ce que l'altitude affichée soit atteinte).
        await pg.evaluate("""v => {
            const s = window.__envol();
            window.__envol({ y: s.y + 200 });
        }""", v)
        await pg.wait_for_timeout(200)
        await pg.evaluate("""async v => {
            // Altitude au-dessus du sol lue à l'image suivante, puis correction.
            const el = document.querySelector('.pill');
            const s = window.__envol();
            const above = parseFloat((el?.textContent || '').split('·')[1]?.replace(',', '.') || '200');
            window.__envol({ y: s.y - above + v.above, mode: 'hover', speed: 0.01 });
        }""", v)
        await pg.wait_for_timeout(6000)  # ombres, arbres, nuages
        await pg.evaluate("window.__envolBird.visible = false")
        png = await pg.screenshot(timeout=240000)
        if d == 'nuit':  # éclaircie pour qu'on distingue le paysage sur une petite vignette
            from PIL import ImageEnhance
            im = ImageEnhance.Brightness(Image.open(io.BytesIO(png)).convert('RGB')).enhance(1.8)
            buf = io.BytesIO()
            im.save(buf, 'PNG')
            png = buf.getvalue()
        save_webp(png, f'decor-{d}', (640, 400))
    await pg.close()


async def oiseaux(browser, ids):
    pg = await browser.new_page(viewport={'width': 640, 'height': 480})
    for b in ids:
        await pg.goto(BASE + f'apercu.html?oiseau={b}')
        await pg.wait_for_function('window.__ready', timeout=120000)
        save_webp(await pg.screenshot(omit_background=True), f'oiseau-{b}', (480, 360))
    await pg.close()


async def main():
    what = sys.argv[1] if len(sys.argv) > 1 else 'tout'
    ids = sys.argv[2:]
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        browser = await p.chromium.launch(executable_path=CHROME, args=args) if CHROME else await p.chromium.launch(args=args)
        if what in ('tout', 'oiseaux'):
            await oiseaux(browser, ids or BIRDS)
        if what in ('tout', 'cartes'):
            await cartes(browser, ids or DECORS)
        await browser.close()


asyncio.run(main())
