# Exporte la maquette « Maison de Robin – maquette 3D » en .glb + liste de collisions pour Envol.
#
# Usage :
#   1. Télécharger le HTML de la maquette (artifact) dans un fichier, ex. maquette.html
#   2. npm i three@0.128.0 --prefix /tmp/three128        (version utilisée par la maquette)
#   3. pip install playwright && playwright install chromium
#   4. python scripts/export-maison.py maquette.html /tmp/three128/node_modules/three public/cartes
#   5. npx @gltf-transform/cli optimize public/cartes/maison.glb public/cartes/maison.glb \
#        --compress meshopt --texture-compress webp --texture-size 512 --simplify false
import asyncio, base64, json, sys
from playwright.async_api import async_playwright
SRC, T, OUT = sys.argv[1], sys.argv[2].rstrip('/') + '/', sys.argv[3]
CHROME = sys.argv[4] if len(sys.argv) > 4 else None
JS = r"""
async () => {
  const {scene,ground,UP,DOWN,JARDIN,grenierG,roofG,toitExt,west,ceilE,labR,labE,labS,labJ,doors,ren} = window.__EXP();
  // Tout afficher : étage, grenier, toit extérieur, sous-sol, jardin ; masquer les étiquettes.
  for (const g of [UP, DOWN, JARDIN, grenierG, roofG, toitExt, west, ceilE]) g.visible = true;
  // Étiquettes et plans de fond gris autour du terrain (Envol pose son propre terrain) masqués.
  for (const g of [labR, labE, labS, labJ, ground]) g.visible = false;
  ren.clippingPlanes = [];
  for (const d of doors) d.tgt = (d.fixed ?? 1.45);
  await new Promise(r => setTimeout(r, 1500));
  scene.updateMatrixWorld(true);
  const doorSet = new Set(); for (const d of doors) d.g.traverse(o => doorSet.add(o));
  const visible = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const cols = []; let skipped = 0;
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  scene.traverse(o => {
    if (!o.isMesh || !visible(o) || doorSet.has(o)) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m && (m.transparent && m.opacity < 0.95)) { skipped++; return; } // vitres : fenêtres ouvertes pour l'oiseau
    const t = o.geometry.type;
    if (!['BoxGeometry','BoxBufferGeometry','ExtrudeGeometry','ExtrudeBufferGeometry'].includes(t)) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox;
    o.matrixWorld.decompose(v, q, s);
    const c = bb.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
    const h = bb.getSize(new THREE.Vector3()).multiply(s).multiplyScalar(0.5);
    h.set(Math.abs(h.x), Math.abs(h.y), Math.abs(h.z));
    if (Math.max(h.x, h.y, h.z) < 0.04) return; // petits détails
    const r = x => Math.round(x * 1000) / 1000;
    const e = [r(c.x), r(c.y), r(c.z), r(h.x), r(h.y), r(h.z)];
    if (Math.abs(q.w) < 0.99999) e.push(r(q.x), r(q.y), r(q.z), r(q.w));
    cols.push(e);
  });
  // Export glTF binaire (sans lumières ni étiquettes).
  const lights = []; scene.traverse(o => { if (o.isLight || o.isSprite) lights.push(o); });
  lights.forEach(l => l.visible = false);
  // Cages en fil de fer (suspensions) : le glTF ne connaît pas le mode fil de fer, elles sortiraient en cylindres noirs pleins.
  scene.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => m.wireframe)) o.visible = false; });
  const buf = await new Promise((res, rej) => new THREE.GLTFExporter().parse(scene, res, { binary: true, onlyVisible: true, maxTextureSize: 512 }));
  const bytes = new Uint8Array(buf); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { glb: btoa(bin), cols, skipped };
}
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1000,'height':700})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.route('**/three.min.js', lambda r: r.fulfill(path=T+'build/three.min.js'))
        await pg.route('**/OrbitControls.js', lambda r: r.fulfill(path=T+'examples/js/controls/OrbitControls.js'))
        src = open(SRC).read()
        assert src.count('function setView(k)') == 1
        src = src.replace('function setView(k)', 'window.__EXP=()=>({scene,ground,UP,DOWN,JARDIN,grenierG,roofG,toitExt,west,ceilE,labR,labE,labS,labJ,doors,ren});function setView(k)')
        html = src.replace('</body>', '<script src="https://x.invalid/GLTFExporter.js"></script></body>')
        await pg.route('**/GLTFExporter.js', lambda r: r.fulfill(path=T+'examples/js/exporters/GLTFExporter.js'))
        open('/tmp/maison_export.html','w').write(html)
        await pg.goto('file:///tmp/maison_export.html'); await pg.wait_for_timeout(2500)
        print('UP défini :', await pg.evaluate("typeof window.__EXP"), errs[:2])
        res = await pg.evaluate(JS)
        open(OUT+'/maison.glb','wb').write(base64.b64decode(res['glb']))
        json.dump(res['cols'], open(OUT+'/maison-collisions.json','w'), separators=(',',':'))
        print('collisions:', len(res['cols']), 'vitres ignorées:', res['skipped'], 'erreurs:', errs[:3])
        await b.close()
asyncio.run(main())
