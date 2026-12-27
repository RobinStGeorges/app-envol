# Exporte la maquette « Maison de Robin – maquette 3D » en .glb + liste de collisions pour Envol.
#
# Usage :
#   1. Télécharger le HTML de la maquette (artifact) dans un fichier, ex. maquette.html
#   2. npm i three@0.128.0 --prefix /tmp/three128        (version utilisée par la maquette)
#   3. pip install playwright && playwright install chromium
#   4. python scripts/export-maison.py maquette.html /tmp/three128/node_modules/three public/cartes
#   5. Textures en WebP d'abord, puis optimisation sans recompresser les textures : la palette de couleurs
#      créée par `optimize` (PaletteBaseColor, 2048 × 4) doit rester en PNG et à sa taille, sinon les couleurs
#      voisines se mélangent dans le jeu (marches d'escalier vertes, dessus de meubles délavés).
#      npx @gltf-transform/cli webp public/cartes/maison.glb /tmp/maison-webp.glb
#      npx @gltf-transform/cli optimize /tmp/maison-webp.glb public/cartes/maison.glb \
#        --compress meshopt --texture-compress false --texture-size 2048 --simplify false
import asyncio, base64, json, sys
from playwright.async_api import async_playwright
SRC, T, OUT = sys.argv[1], sys.argv[2].rstrip('/') + '/', sys.argv[3]
CHROME = sys.argv[4] if len(sys.argv) > 4 else None
JS = r"""
async () => {
  const {scene,cols,ground,UP,DOWN,JARDIN,VOISINS,grenierG,roofG,toitExt,west,ceilE,labR,labE,labS,labJ,doors,ren} = window.__EXP();
  // Tout afficher : étage, grenier, toit extérieur, sous-sol, jardin et tout le quartier (maisons, jardins, rues) ; masquer les étiquettes.
  for (const g of [UP, DOWN, JARDIN, VOISINS, grenierG, roofG, toitExt, west, ceilE]) g.visible = true;
  // Étiquettes et plans de fond gris autour du terrain (Envol pose son propre terrain) masqués.
  for (const g of [labR, labE, labS, labJ, ground]) g.visible = false;
  ren.clippingPlanes = [];
  scene.updateMatrixWorld(true);
  // Portes : ouvertes à 90°, du côté où le battant ne rentre pas dans un mur (murs = boîtes `cols` de la maquette).
  const inCol = (x, y, z) => cols.some(c => x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && y > c.y0 && y < c.y1);
  for (const d of doors) {
    if (d.fixed !== undefined) { d.tgt = d.fixed; continue; }
    const hinge = d.g.getWorldPosition(new THREE.Vector3());
    const L = d.ax === 'x' ? d.col.x1 - d.col.x0 : d.col.z1 - d.col.z0;
    const score = ang => { let hits = 0; const th = d.base + ang;
      for (const f of [0.35, 0.65, 0.95]) { const x = hinge.x + Math.cos(th) * L * f, z = hinge.z - Math.sin(th) * L * f; if (inCol(x, hinge.y + 1, z)) hits++; }
      return hits; };
    d.tgt = score(1.55) <= score(-1.55) ? 1.55 : -1.55;
  }
  // Porte du garage (panneau plein + nervures) : retirée, le garage est ouvert sur la rue.
  DOWN.updateMatrixWorld(true);
  DOWN.traverse(o => { if (!o.isMesh) return; const bb = new THREE.Box3().setFromObject(o), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    if (c.x > 0.3 && c.x < 2.95 && c.z > 8.35 && c.z < 8.7 && c.y > -2.25 && c.y < -0.2 && sz.z < 0.3 && sz.x > 2) o.visible = false; });
  await new Promise(r => setTimeout(r, 1500));
  scene.updateMatrixWorld(true);
  const doorSet = new Set(); for (const d of doors) d.g.traverse(o => doorSet.add(o));
  const visible = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const out = [], cols2 = out; let skipped = 0;
  // Murs extrudés (pignons, murs percés) : pavage précis de la forme réelle, trous compris
  // (passage du grenier, fenêtres des pignons), au lieu d'une seule boîte qui les bouche.
  const slabBoxes = (o, floorSide = 0) => {
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const P = g.attributes.position, v = [];
    for (let i = 0; i < P.count; i++) v.push(new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld));
    const bb = new THREE.Box3().setFromPoints(v), sz = bb.getSize(new THREE.Vector3());
    const ax = [sz.x, sz.y, sz.z].indexOf(Math.min(sz.x, sz.y, sz.z));
    const [a, b] = [0, 1, 2].filter(i => i !== ax);
    const get = (p, i) => i === 0 ? p.x : i === 1 ? p.y : p.z;
    const C = 0.08, mn = [get(bb.min, a), get(bb.min, b)];
    const na = Math.max(1, Math.ceil((get(bb.max, a) - mn[0]) / C)), nb = Math.max(1, Math.ceil((get(bb.max, b) - mn[1]) / C));
    const fill = new Uint8Array(na * nb);
    for (let t = 0; t < v.length; t += 3) {
      const A = [get(v[t], a), get(v[t], b)], B = [get(v[t+1], a), get(v[t+1], b)], Cc = [get(v[t+2], a), get(v[t+2], b)];
      const area = (B[0]-A[0])*(Cc[1]-A[1]) - (Cc[0]-A[0])*(B[1]-A[1]);
      if (Math.abs(area) < 1e-6) continue; // faces de chant
      const i0 = Math.max(0, Math.floor((Math.min(A[0],B[0],Cc[0]) - mn[0]) / C)), i1 = Math.min(na - 1, Math.floor((Math.max(A[0],B[0],Cc[0]) - mn[0]) / C));
      const j0 = Math.max(0, Math.floor((Math.min(A[1],B[1],Cc[1]) - mn[1]) / C)), j1 = Math.min(nb - 1, Math.floor((Math.max(A[1],B[1],Cc[1]) - mn[1]) / C));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const px = mn[0] + (i + 0.5) * C, py = mn[1] + (j + 0.5) * C;
        const s1 = (B[0]-A[0])*(py-A[1]) - (px-A[0])*(B[1]-A[1]), s2 = (Cc[0]-B[0])*(py-B[1]) - (px-B[0])*(Cc[1]-B[1]), s3 = (A[0]-Cc[0])*(py-Cc[1]) - (px-Cc[0])*(A[1]-Cc[1]);
        if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) fill[j * na + i] = 1;
      }
    }
    // Regroupe les cases pleines en rectangles (rangées, puis fusion verticale des rangées identiques).
    const rects = [], open = new Map();
    for (let j = 0; j <= nb; j++) {
      const runs = new Set();
      if (j < nb) for (let i = 0; i < na; ) { if (!fill[j*na+i]) { i++; continue; } let k = i; while (k < na && fill[j*na+k]) k++; runs.add(i + ',' + k); i = k; }
      for (const [key, r] of [...open]) if (!runs.has(key)) { rects.push(r); open.delete(key); }
      for (const key of runs) { if (open.has(key)) open.get(key).j1 = j + 1; else { const [i0, i1] = key.split(',').map(Number); open.set(key, { i0, i1, j0: j, j1: j + 1 }); } }
    }
    const r3 = x => Math.round(x * 1000) / 1000;
    let mid = (get(bb.min, ax) + get(bb.max, ax)) / 2, half = Math.max(0.02, (get(bb.max, ax) - get(bb.min, ax)) / 2);
    // Plan horizontal (sol ou plafond) : dalle de 6 cm sous le sol (ou au-dessus du plafond), surface inchangée.
    if (floorSide) { half = 0.03; mid = mid - floorSide * 0.03; }
    return rects.map(r => { const c = [0, 0, 0], h = [0, 0, 0];
      c[a] = mn[0] + (r.i0 + r.i1) / 2 * C; h[a] = (r.i1 - r.i0) / 2 * C;
      c[b] = mn[1] + (r.j0 + r.j1) / 2 * C; h[b] = (r.j1 - r.j0) / 2 * C;
      c[ax] = mid; h[ax] = half;
      return [r3(c[0]), r3(c[1]), r3(c[2]), r3(h[0]), r3(h[1]), r3(h[2])]; });
  };
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  scene.traverse(o => {
    if (!o.isMesh || !visible(o) || doorSet.has(o)) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m && (m.transparent && m.opacity < 0.95)) { skipped++; return; } // vitres : fenêtres ouvertes pour l'oiseau
    const t = o.geometry.type;
    if (t === 'ExtrudeGeometry' || t === 'ExtrudeBufferGeometry') { slabBoxes(o).forEach(e => cols2.push(e)); return; }
    // Sols et plafonds (plans horizontaux) : sans eux, l'oiseau traversait le plancher du RDC jusqu'au sous-sol.
    if (['PlaneGeometry','PlaneBufferGeometry','ShapeGeometry','ShapeBufferGeometry','CircleGeometry','CircleBufferGeometry'].includes(t)) {
      const n = o.geometry.attributes.normal;
      if (!n) return;
      const wn = new THREE.Vector3().fromBufferAttribute(n, 0).applyMatrix3(new THREE.Matrix3().getNormalMatrix(o.matrixWorld)).normalize();
      if (Math.abs(wn.y) < 0.97) return; // plans verticaux : décor
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), sz = bb.getSize(new THREE.Vector3());
      if (sz.x * sz.z < 0.05) return; // petits détails (tapis de souris, assiettes…)
      slabBoxes(o, Math.sign(wn.y)).forEach(e => cols2.push(e));
      return;
    }
    if (!['BoxGeometry','BoxBufferGeometry'].includes(t)) return;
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
    out.push(e);
  });
  // Objets instanciés à couleurs variées (branches du grand conifère) : GLTFExporter r128 n'en garde qu'un seul.
  // On les fusionne par teinte (4 nuances), une matière unie chacune : la palette d'`optimize` les reprend.
  const inst = []; scene.traverse(o => { if (o.isInstancedMesh) inst.push(o); });
  for (const o of inst) {
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, N = g.attributes.normal;
    const groups = new Map(), M4 = new THREE.Matrix4(), c = new THREE.Color(), p = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (let i = 0; i < o.count; i++) {
      c.copy(o.material.color); if (o.instanceColor) c.multiply(new THREE.Color().fromArray(o.instanceColor.array, i * 3));
      const hsl = c.getHSL({}), key = (hsl.h < 0.17 ? 'b' : 'v') + Math.min(2, Math.floor(hsl.l * 16));
      let e = groups.get(key); if (!e) groups.set(key, e = { c: c.clone(), pos: [], nor: [] });
      o.getMatrixAt(i, M4); nm.getNormalMatrix(M4);
      for (let k = 0; k < P.count; k++) { p.fromBufferAttribute(P, k).applyMatrix4(M4); e.pos.push(p.x, p.y, p.z); p.fromBufferAttribute(N, k).applyMatrix3(nm).normalize(); e.nor.push(p.x, p.y, p.z); }
    }
    for (const e of groups.values()) {
      const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(e.pos, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(e.nor, 3));
      b.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(e.pos.length / 3 * 2).fill(0), 2));
      const me = new THREE.Mesh(b, new THREE.MeshStandardMaterial({ color: e.c, roughness: 0.95 })); me.applyMatrix4(o.matrix); o.parent.add(me);
    }
    o.visible = false;
  }
  // Export glTF binaire (sans lumières ni étiquettes).
  const lights = []; scene.traverse(o => { if (o.isLight || o.isSprite) lights.push(o); });
  lights.forEach(l => l.visible = false);
  // Cages en fil de fer (suspensions) : le glTF ne connaît pas le mode fil de fer, elles sortiraient en cylindres noirs pleins.
  scene.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => m.wireframe)) o.visible = false; });
  const buf = await new Promise((res, rej) => new THREE.GLTFExporter().parse(scene, res, { binary: true, onlyVisible: true, maxTextureSize: 512 }));
  const bytes = new Uint8Array(buf); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { glb: btoa(bin), cols: out, skipped };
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
        src = src.replace('function setView(k)', 'window.__EXP=()=>({scene,cols,ground,UP,DOWN,JARDIN,VOISINS,grenierG,roofG,toitExt,west,ceilE,labR,labE,labS,labJ,doors,ren});function setView(k)')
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
