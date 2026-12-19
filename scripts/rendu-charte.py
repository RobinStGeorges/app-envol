"""Illustrations de la charte rendues par le jeu (interface cachée) : écran titre et vignette de la maison.

Serveur de dev lancé (npm run dev), puis : python scripts/rendu-charte.py
Sorties : public/apercus/titre-maison.webp (1600 × 900) et public/apercus/decor-maison.webp (640 × 400).
Un plan JSON en argument remplace les deux vues : [{"name", "w", "h", "js": [...], "wait"}].
"""
import json, os, sys
from playwright.sync_api import sync_playwright
BASE = "http://127.0.0.1:5183/envol/sandbox.html"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "apercus")
TMP = os.path.join(os.path.dirname(__file__), "..", "node_modules", ".cache")
os.makedirs(TMP, exist_ok=True)
plan = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else [
    # Soleil couchant, du fond du jardin vers la maison (écran titre).
    {"name": "titre", "js": ["window.__envolSky.force = 0.722", "window.__envol({x:9.5,z:-21,y:4.2,yaw:3.55,pitch:-0.14,mode:'hover',speed:0.01})"], "wait": 4500},
    # Fin d'après-midi, même point de vue (vignette de la carte).
    {"name": "vignette", "js": ["window.__envolSky.force = 0.69", "window.__envol({x:9.5,z:-21,y:4.2,yaw:3.55,pitch:-0.14,mode:'hover',speed:0.01})"], "wait": 4500},
]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS, headless=True)
    for v in plan:
        ctx = b.new_context(viewport={"width": v.get("w", 1600), "height": v.get("h", 900)}, device_scale_factor=1)
        ctx.add_init_script("localStorage.setItem('envol:settings', %s);" % json.dumps(json.dumps(v.get("settings", {"bird": "mesange", "decor": "maison", "graphics": "max", "camera": {"fov": 0, "distance": 1.6, "height": 12}}))))
        page = ctx.new_page()
        page.goto(BASE + "#/vol")
        page.wait_for_function("() => !!window.__envolInfo", timeout=120000)
        page.wait_for_timeout(2000)
        for js in v.get("js", []):
            page.evaluate(js)
        page.wait_for_timeout(v.get("wait", 4000))
        page.add_style_tag(content=".fly > :not(canvas) { display: none !important; }")
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(TMP, f"{v['name']}.png"))
        print("ok", v["name"], flush=True)
        ctx.close()
    b.close()

# Conversion en WebP (Pillow) : titre éclairci un peu, vignette recadrée en 16:10.
from PIL import Image, ImageEnhance  # noqa: E402

if len(sys.argv) == 1:
    im = Image.open(os.path.join(TMP, "titre.png")).convert("RGB")
    im = ImageEnhance.Color(ImageEnhance.Brightness(im).enhance(1.07)).enhance(1.05)
    im.save(os.path.join(OUT, "titre-maison.webp"), quality=80, method=6)
    a = Image.open(os.path.join(TMP, "vignette.png")).convert("RGB")
    w, h = a.size
    cw = int(h * 16 / 10)
    x0 = (w - cw) // 2 + 60
    a.crop((x0, 0, x0 + cw, h)).resize((640, 400), Image.LANCZOS).save(os.path.join(OUT, "decor-maison.webp"), quality=82, method=6)
    print("images écrites dans public/apercus")
