"""Robin et Justine pour Envol : corps sculpté par champs de distance (humain_formes.py, sdf.py), maillé,
allégé, peint (texture « cuite » à partir des matières et de motifs procéduraux), squeletté (poids
automatiques), exporté en .glb.

Usage :  PERSO=robin|justine LOD=pc|mobile python build_humain.py   → out/<perso>_<lod>.glb (+ .blend)
"""
import math
import os
import sys
import time

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import builder as B  # noqa: E402
import sdf  # noqa: E402
import humain_formes as HF  # noqa: E402
import humain_peinture as PE  # noqa: E402

PERSO = os.environ.get('PERSO', 'robin')
LOD = os.environ.get('LOD', 'pc')
APERCU = os.environ.get('APERCU', '')  # « 1 » : maillage grossier, sans squelette (réglage des formes)
OUT = os.path.join(os.path.dirname(__file__), 'out')
os.makedirs(OUT, exist_ok=True)
Q = {
    'pc': dict(h_corps=0.0042, h_tete=0.0015, h_main=0.0016, h_pied=0.0022, h_chev=0.0022, tex=1024,
               tri=dict(corps=10000, tete=6000, main=1100, pied=1100, cheveux=3200, jupe=1800, noeud=500, oeil=380)),
    'mobile': dict(h_corps=0.006, h_tete=0.0022, h_main=0.0024, h_pied=0.003, h_chev=0.003, tex=512,
                   tri=dict(corps=3800, tete=2200, main=320, pied=380, cheveux=1100, jupe=700, noeud=160, oeil=120)),
}[LOD]
if APERCU:
    Q = dict(Q, h_corps=0.008, h_tete=0.003, h_main=0.003, h_pied=0.004, h_chev=0.004)

P = HF.Perso(PERSO)
robin = PERSO == 'robin'
t0 = time.time()


def log(*a):
    print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)


def mesh_from(sc, h, name, target, keep_small=False):
    """Champ de distance → maillage Blender allégé à `target` triangles ; renvoie l'objet et la sculpture."""
    v, f = sc.mesh(h)
    if not keep_small:
        v, f = sdf.largest_component(v, f)
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], f.tolist())
    me.validate()
    obj = B.link(bpy.data.objects.new(name, me), coll)
    bpy.context.view_layer.objects.active = obj
    n0 = len(me.polygons)
    if target and n0 > target:
        d = obj.modifiers.new('Allègement', 'DECIMATE')
        d.ratio = target / n0
        d.use_collapse_triangulate = True
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=d.name)
        obj.select_set(False)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    log(f'{name}: {n0} → {len(me.polygons)} triangles')
    obj['sculpt_id'] = name
    SCULPTS[name] = sc
    return obj


def verts_of(obj):
    me = obj.data
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def normals_of(obj):
    me = obj.data
    no = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('normal', no)
    return no.reshape(-1, 3)


def set_colors(obj, cols):
    me = obj.data
    ca = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    c = np.ones((len(me.vertices), 4), np.float32)
    c[:, :3] = B.to_linear(np.clip(cols, 0, 1))
    ca.data.foreach_set('color', c.ravel())


# =============================================================================================
B.clean_scene()
root = B.new_collection(PERSO.capitalize())
coll = B.new_collection('Pièces', root)
SCULPTS = {}
parts = {}

if robin:
    corps_sc = HF.robin_corps(P)
    tete_sc = HF.robin_tete(P)
else:
    corps_sc = HF.justine_corps(P)
    tete_sc = HF.justine_tete(P)
parts['corps'] = mesh_from(corps_sc, Q['h_corps'], 'corps', Q['tri']['corps'])
parts['tete'] = mesh_from(tete_sc, Q['h_tete'], 'tete', Q['tri']['tete'])
for s, nm in ((1, 'R'), (-1, 'L')):
    hand = HF.main(P, s, femme=not robin)
    o = mesh_from(hand, Q['h_main'], f'main.{nm}', Q['tri']['main'])
    PE.place_main(o, P, s)
    parts[f'main.{nm}'] = o
    shoe = HF.chaussure(P, femme=not robin)
    o = mesh_from(shoe, Q['h_pied'], f'pied.{nm}', Q['tri']['pied'], keep_small=True)
    if s < 0:
        PE.mirror_x(o)
    parts[f'pied.{nm}'] = o
if robin:
    parts['noeud'] = mesh_from(HF.noeud_papillon(P), 0.0012 if not APERCU else 0.002, 'noeud', Q['tri']['noeud'])
else:
    parts['cheveux'] = mesh_from(HF.justine_cheveux(P), Q['h_chev'], 'cheveux', Q['tri']['cheveux'])
    parts['jupe'] = PE.jupe(P, coll, Q['tri']['jupe'])
GAZE = {}
for s, nm in ((1, 'R'), (-1, 'L')):
    parts[f'oeil.{nm}'] = PE.oeil(P, s, coll, Q['tri']['oeil'])
    GAZE[f'oeil.{nm}'] = list(parts[f'oeil.{nm}']['gaze'])

# Couleurs par matière (aperçu) ou texture cuite.
for name, o in parts.items():
    sc = SCULPTS.get(o.get('sculpt_id', ''), None)
    v = verts_of(o)
    if name.startswith('main') or name.startswith('pied'):
        v = PE.local_points(o, v)
    lab = sc.labels(v) if sc is not None else np.full(len(v), int(o.get('label', HF.PEAU)), np.int16)
    if 'cols' in o.keys():
        continue
    set_colors(o, PE.couleurs(PERSO, lab, verts_of(o), normals_of(o)))

out = os.path.join(OUT, f'{PERSO}_{LOD}{"_apercu" if APERCU else ""}')
if APERCU:
    mat = B.mat_simple('Peau', (1, 1, 1), rough=0.8, vertex=True)
    for o in parts.values():
        if not o.data.materials:
            o.data.materials.append(mat)
    bpy.ops.export_scene.gltf(filepath=out + '.glb', export_format='GLB', export_vertex_color='ACTIVE', export_yup=True)
    log('aperçu', out + '.glb')
    sys.exit(0)

# =============================================================================================
# Squelette (mêmes noms que gltfHumain.ts) : positions tirées des repères anatomiques.
H = P.H
C_ = P.tete_c
L = P.pied_len
heel_y = P.cheville[1] - 0.075 * L / 0.275
ball = lambda s: (s * (P.cheville[0] + 0.004), heel_y + 0.73 * L, 0.024)  # noqa: E731
toe = lambda s: (s * (P.cheville[0] + 0.006), heel_y + L, 0.02)  # noqa: E731
mx = lambda v, s: (float(v[0]) * s, float(v[1]), float(v[2]))  # noqa: E731
hz = float(P.hanche[2])
BONES = [
    ('racine', (0, -0.1, 0.0), (0, 0.0, 0.0), None),
    ('bassin', (0, 0.0, hz), (0, 0.004, P.taille - 0.02), 'racine'),
    ('colonne', (0, 0.004, P.taille - 0.02), (0, 0.0, P.taille + 0.16 * P.k), 'bassin'),
    ('poitrine', (0, 0.0, P.taille + 0.16 * P.k), (0, -0.008, P.cou_bas), 'colonne'),
    ('cou', (0, -0.008, P.cou_bas), (0, -0.006, float(C_[2]) - 0.08 * P.k), 'poitrine'),
    ('tete', (0, -0.006, float(C_[2]) - 0.08 * P.k), (0, 0.0, float(C_[2]) + 0.1 * P.k), 'cou'),
]
for s, nm in ((1, 'R'), (-1, 'L')):
    BONES += [
        (f'epaule.{nm}', (s * 0.03, -0.006, P.cou_bas - 0.025), mx(P.epaule, s), 'poitrine'),
        (f'bras.{nm}', mx(P.epaule, s), mx(P.coude, s), f'epaule.{nm}'),
        (f'avantbras.{nm}', mx(P.coude, s), mx(P.poignet, s), f'bras.{nm}'),
        (f'main.{nm}', mx(P.poignet, s), mx(P.poignet + P.dir_avbras * P.L_main * 0.6, s), f'avantbras.{nm}'),
        (f'cuisse.{nm}', mx(P.hanche, s), mx(P.genou, s), 'bassin'),
        (f'jambe.{nm}', mx(P.genou, s), mx(P.cheville, s), f'cuisse.{nm}'),
        (f'pied.{nm}', mx(P.cheville, s), ball(s), f'jambe.{nm}'),
        (f'orteils.{nm}', ball(s), toe(s), f'pied.{nm}'),
    ]
if not robin:
    BONES.append(('cheveux', (0, -0.095, float(C_[2]) - 0.035), (0, -0.112, 1.2), 'tete'))
arm = B.armature(BONES, root)
log('squelette :', len(BONES), 'os')


def weights_by(o, fn):
    """Groupes de sommets d'une pièce : fn(points) → {os: poids (n,)}."""
    v = verts_of(o)
    w = fn(v)
    tot = sum(w.values())
    tot = np.where(tot > 1e-6, tot, 1.0)
    for name, ww in w.items():
        g = o.vertex_groups.get(name) or o.vertex_groups.new(name=name)
        ww = ww / tot
        for val in np.unique(np.round(ww, 3)):
            if val <= 0.001:
                continue
            idx = np.nonzero(np.round(ww, 3) == val)[0].tolist()
            g.add(idx, float(val), 'REPLACE')


def smooth01(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# Corps : poids automatiques (chaleur des os), comme le chat.
bpy.ops.object.select_all(action='DESELECT')
parts['corps'].select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
bpy.ops.object.select_all(action='DESELECT')
log('poids automatiques du corps')

# Tête et cou : poitrine → cou → tête selon la hauteur.
neck_lo, neck_hi, head_lo = P.cou_bas + 0.005, P.cou_bas + 0.06 * P.k, float(C_[2]) - 0.085 * P.k


def w_tete(v):
    z = v[:, 2]
    a = smooth01(neck_lo - 0.02, neck_lo + 0.02, z)
    b = smooth01(head_lo - 0.025, head_lo + 0.015, z)
    return {'poitrine': 1 - a, 'cou': a * (1 - b), 'tete': b}


weights_by(parts['tete'], w_tete)
for nm in ('R', 'L'):
    weights_by(parts[f'oeil.{nm}'], lambda v: {'tete': np.ones(len(v))})
    s = 1 if nm == 'R' else -1
    wr = np.asarray(P.poignet) * np.array([s, 1, 1])

    def w_main(v, wr=wr, nm=nm):
        t = (v - wr) @ (P.dir_avbras * np.array([s, 1, 1]))
        a = smooth01(-0.01, 0.02, t)
        return {f'main.{nm}': a, f'avantbras.{nm}': 1 - a}
    weights_by(parts[f'main.{nm}'], w_main)
    by = heel_y + 0.73 * L

    def w_pied(v, by=by, nm=nm):
        a = smooth01(by - 0.015, by + 0.02, v[:, 1])
        up = smooth01(0.075, 0.11, v[:, 2])  # haut de la tige : suit un peu la jambe
        return {f'orteils.{nm}': a * (1 - up), f'pied.{nm}': (1 - a) * (1 - up), f'jambe.{nm}': up}
    weights_by(parts[f'pied.{nm}'], w_pied)
if robin:
    weights_by(parts['noeud'], lambda v: {'poitrine': np.full(len(v), 0.6), 'cou': np.full(len(v), 0.4)})
else:
    def w_cheveux(v):
        z = v[:, 2]
        hang = smooth01(float(C_[2]) - 0.05, float(C_[2]) - 0.14, z)  # partie qui tombe
        back = smooth01(-0.02, -0.06, v[:, 1])
        front = 1 - back
        return {'tete': 1 - hang, 'cheveux': hang * back, 'poitrine': hang * front}
    weights_by(parts['cheveux'], w_cheveux)

    def w_jupe(v):
        # Le devant de la jupe suit davantage les cuisses (genoux qui avancent en marchant ou accroupi).
        z = v[:, 2]
        front = smooth01(-0.04, 0.14, v[:, 1])
        u = smooth01(0.95, 0.52, z) * (0.72 + 0.26 * front)
        side = smooth01(-0.07, 0.07, v[:, 0])
        return {'bassin': 1 - u, 'cuisse.R': u * side, 'cuisse.L': u * (1 - side)}
    weights_by(parts['jupe'], w_jupe)
log('poids des pièces')

# =============================================================================================
# Atlas UV : chaque pièce dépliée à part, densité de texels choisie par pièce (le visage plus fin), puis
# rangée avec les autres ; la texture est « cuite » texel par texel (humain_texture.py, humain_couleurs.py).
import humain_texture as TX  # noqa: E402
import humain_couleurs as CO  # noqa: E402

DENS = {'tete': 2.4, 'oeil': 3.2, 'main': 1.5, 'pied': 1.25, 'noeud': 2.2, 'cheveux': 1.1, 'jupe': 0.9, 'corps': 1.0}
order = list(parts.keys())
for idx, name in enumerate(order):
    o = parts[name]
    me = o.data
    a = me.attributes.new('part', 'INT', 'FACE')
    a.data.foreach_set('value', [idx] * len(me.polygons))
    for ca in list(me.color_attributes):
        me.color_attributes.remove(ca)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(False)
    # Échelle commune (m → UV) puis densité propre à la pièce.
    me.calc_loop_triangles()
    uvl = me.uv_layers.active.data
    uv = np.empty(len(me.loops) * 2, np.float32)
    uvl.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    v = verts_of(o)
    tl = np.array([lt.loops[:] for lt in me.loop_triangles])
    tv = np.array([lt.vertices[:] for lt in me.loop_triangles])
    a3 = np.linalg.norm(np.cross(v[tv[:, 1]] - v[tv[:, 0]], v[tv[:, 2]] - v[tv[:, 0]]), axis=1).sum() / 2
    u0, u1, u2 = uv[tl[:, 0]], uv[tl[:, 1]], uv[tl[:, 2]]
    a2 = np.abs((u1[:, 0] - u0[:, 0]) * (u2[:, 1] - u0[:, 1]) - (u2[:, 0] - u0[:, 0]) * (u1[:, 1] - u0[:, 1])).sum() / 2
    dens = DENS[name.split('.')[0]]
    uv *= math.sqrt(a3 / max(a2, 1e-12)) * dens
    uvl.foreach_set('uv', uv.ravel())

# Réunion en un seul objet (un seul dessin dans le jeu), puis rangement des îlots dans le carré UV.
bpy.ops.object.select_all(action='DESELECT')
for o in parts.values():
    o.select_set(True)
body = parts['corps']
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body.name = 'Personnage'
body.data.name = 'Personnage'
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')
body.select_set(False)
log('atlas UV :', len(body.data.polygons), 'triangles')

# Cuisson de la texture.
me = body.data
me.calc_loop_triangles()
S = Q['tex']
uv = np.empty(len(me.loops) * 2, np.float32)
me.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2).astype(np.float64)
v = verts_of(body).astype(np.float64)
nrm = normals_of(body).astype(np.float64)
lv = np.empty(len(me.loops), np.int64)
me.loops.foreach_get('vertex_index', lv)
tl = np.array([lt.loops[:] for lt in me.loop_triangles])
tp = np.array([lt.polygon_index for lt in me.loop_triangles])
pa = np.empty(len(me.polygons), np.int64)
me.attributes['part'].data.foreach_get('value', pa)
tex_idx, X, N, T = TX.rasterize(uv, v[lv], nrm[lv], tl, S)
part_of = pa[tp[T]]
img = np.zeros((S * S, 3), np.float64)
filled = np.zeros(S * S, bool)
for idx, name in enumerate(order):
    m = part_of == idx
    if not m.any():
        continue
    Xi, Ni = X[m], N[m]
    sc = SCULPTS.get(name)
    if name.startswith('pied'):
        loc = Xi * np.array([-1, 1, 1]) if name.endswith('L') else Xi
        lab = sc.labels(loc.astype(np.float32))
    elif name in ('corps', 'tete', 'noeud') or name.startswith('cheveux'):
        lab = sc.labels(Xi.astype(np.float32))
    else:
        lab = np.full(len(Xi), {'jupe': HF.ROBE}.get(name, HF.PEAU), np.int16)
    lab = np.where(lab < 0, HF.PEAU, lab)
    extra = {}
    if name == 'tete' and hasattr(sc, 'beard_region'):
        extra['beard_region'] = sc.beard_region
    if name.startswith('oeil'):
        extra['gaze'] = GAZE[name]
    col = CO.peindre(PERSO, P, name, Xi, Ni, lab, extra)
    img[tex_idx[m]] = col
    filled[tex_idx[m]] = True
    log(f'peint {name} : {m.sum()} texels')
img = img.reshape(S, S, 3)
filled = filled.reshape(S, S)
img = TX.blur(img, filled, 0.45 if S >= 1024 else 0.3)
img = TX.dilate(img, filled, 8)
tex_path = os.path.join(OUT, f'{PERSO}_{LOD}.png')
TX.save(img, tex_path)
log('texture', tex_path, f'{filled.mean() * 100:.0f} % de l’atlas utilisé')

mat = bpy.data.materials.new(PERSO.capitalize())
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes.get('Principled BSDF')
im = nt.nodes.new('ShaderNodeTexImage')
im.image = bpy.data.images.load(tex_path)
nt.links.new(im.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.82
if 'Specular IOR Level' in bsdf.inputs:
    bsdf.inputs['Specular IOR Level'].default_value = 0.3
me.materials.clear()
me.materials.append(mat)
if 'part' in me.attributes:
    me.attributes.remove(me.attributes['part'])

me.validate(clean_customdata=False)
me.update()
bpy.ops.wm.save_as_mainfile(filepath=out + '.blend')
bpy.ops.export_scene.gltf(filepath=out + '.glb', export_format='GLB', export_skins=True, export_morph=False, export_apply=False,
                          export_image_format='WEBP', export_yup=True)
tris = sum(len(p.vertices) - 2 for p in me.polygons)
log('export', out + '.glb', os.path.getsize(out + '.glb') // 1024, 'Ko ;', tris, 'triangles,', len(BONES), 'os')
