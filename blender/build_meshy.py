"""Robin et Justine à partir des modèles Meshy (image → 3D, texturés, sans squelette) : orientés, mis à l'échelle,
allégés, squelettés avec les os du jeu (mêmes noms que gltfHumain.ts), poids calculés, exportés en .glb.

Usage :  PERSO=robin|justine LOD=pc|mobile SRC=modele.glb python build_meshy.py   → out/<perso>_<lod>.glb
         REPERES=1 … : rendu de contrôle des articulations (out/<perso>_reperes.png), sans export.
Les modèles Meshy du plan gratuit sont sous licence CC BY 4.0 (créditer Meshy).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

PERSO = os.environ.get('PERSO', 'robin')
LOD = os.environ.get('LOD', 'pc')
SRC = os.environ['SRC']
OUT = os.environ.get('OUT', os.path.join(os.path.dirname(__file__), 'out'))
os.makedirs(OUT, exist_ok=True)
robin = PERSO == 'robin'
H = 1.85 if robin else 1.65
TRI = {'pc': 30000, 'mobile': 8000}[LOD]
TEX = {'pc': 2048, 'mobile': 1024}[LOD]


def log(*a):
    print('[meshy]', *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
for o in list(bpy.context.scene.objects):
    if o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
body.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = body.data


def co_of():
    a = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', a)
    return a.reshape(-1, 3).astype(np.float64)


# Orientation : Meshy regarde vers -Y ; le jeu attend +Y (devant). Pieds au sol, taille réelle.
co = co_of()
co[:, :2] *= -1
co[:, 2] -= co[:, 2].min()
co *= H / co[:, 2].max()
co[:, 0] -= (co[:, 0].max() + co[:, 0].min()) / 2
me.vertices.foreach_set('co', co.astype(np.float32).ravel())
me.update()

# Soudure des sommets doublés (l'allègement vient après la mesure des repères, faite sur le maillage complet).
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.0004)
bpy.ops.object.mode_set(mode='OBJECT')


# =============================================================================================
# Repères anatomiques mesurés sur le maillage (pose en A, symétrique).
def tranche(z, w=0.012, side=None, xmin=None, xmax=None):
    m = np.abs(co[:, 2] - z) < w
    if side is not None:
        m &= co[:, 0] * side > 0
    if xmin is not None:
        m &= np.abs(co[:, 0]) >= xmin
    if xmax is not None:
        m &= np.abs(co[:, 0]) <= xmax
    return co[m]


k = H / 1.85 if robin else H / 1.65
# Bras : points nettement à l'extérieur du tronc, entre la hanche et l'épaule. Axe principal (ACP).


def demi_largeur(z, w=0.008):
    """Demi-largeur du bloc central d'une tranche (on s'arrête au premier vide : les bras ne comptent pas)."""
    ax_ = np.abs(tranche(z, w)[:, 0])
    occ = np.bincount((ax_ / 0.005).astype(int), minlength=200) > 0
    i = 0
    while i + 1 < len(occ) and (occ[i + 1] or (i + 2 < len(occ) and occ[i + 2])):
        i += 1
    return (i + 1) * 0.005


arms = {}
for s in (1, -1):
    centres = []
    for z in np.arange(H * 0.42, H * 0.82, H * 0.005):
        p = tranche(z, 0.004, side=s)
        if len(p) < 10:
            continue
        o = np.argsort(np.abs(p[:, 0]))
        xs = np.abs(p[o, 0])
        gaps = np.nonzero(np.diff(xs) > 0.012)[0]
        if len(gaps):
            g = gaps[-1]
            arm_p = p[o][g + 1:]
            if 8 <= len(arm_p) and xs[-1] - xs[g + 1] < 0.16 * k:
                centres.append(np.r_[arm_p[:, 0].mean(), arm_p[:, 1].mean(), z, xs[g]])
    centres = np.array(centres)
    z_pit = centres[:, 2].max()                              # aisselle : plus haute tranche où le bras est séparé
    tw_s = np.median(centres[centres[:, 2] > z_pit - 0.12, 3])  # largeur du tronc juste sous l'aisselle
    c = centres[:, :3].mean(0)
    u, sv, vt = np.linalg.svd(centres[:, :3] - c, full_matrices=False)
    ax = vt[0] * (1 if vt[0][2] < 0 else -1)
    sh0 = c + ax * ((z_pit - c[2]) / ax[2])                 # l'axe du bras à hauteur d'aisselle
    near = (np.abs(co[:, 0] - sh0[0]) < 0.02) & (np.abs(co[:, 1] - sh0[1]) < 0.06) & (co[:, 2] < H * 0.9)
    top = co[near, 2].max()                                  # dessus de l'épaule, à l'aplomb du bras
    sh = c + ax * ((top - 0.055 * k - c[2]) / ax[2])         # articulation ~5,5 cm sous le dessus de l'épaule
    low = centres[:, 2].min()
    m = (np.abs(co[:, 2] - low) < 0.08) & (co[:, 0] * s > tw_s)
    tip_z = co[m, 2].min() if m.any() else low
    tip = c + ax * ((tip_z - c[2]) / ax[2])
    L = np.linalg.norm(tip - sh)
    wr = sh + ax * L * 0.77
    el = sh + ax * L * 0.43 + np.array([0, -0.012 * k, 0])
    # Coude, poignet, bout des doigts : sur les centres mesurés à leur hauteur (l'avant-bras n'est pas dans l'axe du
    # bras : les mains de Meshy pendent souvent un peu en avant).
    def centre_a(z, c_=centres):
        m_ = np.abs(c_[:, 2] - z) < 0.015
        return c_[m_, :2].mean(0) if m_.any() else None
    for p_ in (el, wr):
        cc = centre_a(p_[2])
        if cc is not None:
            p_[0], p_[1] = cc[0], cc[1] + (-0.012 * k if p_ is el else 0)
    mh = (co[:, 0] * s > tw_s + 0.01) & (co[:, 2] < wr[2]) & (co[:, 2] > wr[2] - 0.25 * k) & \
        (np.linalg.norm(co[:, :2] - wr[:2], axis=1) < 0.08 * k)
    if mh.sum() > 20:
        hp = co[mh]
        tip = hp[np.argmin(hp[:, 2])].copy()
        tip[0], tip[1] = np.median(hp[hp[:, 2] < tip[2] + 0.03, 0]), np.median(hp[hp[:, 2] < tip[2] + 0.03, 1])
    arms[s] = dict(sh=sh, el=el, wr=wr, tip=tip, ax=ax, tw=tw_s, pit=z_pit)
tw = float(np.mean([arms[s]['tw'] for s in (1, -1)]))
z_sh = float(np.mean([arms[s]['sh'][2] for s in (1, -1)]))
# Jambes : centre des tranches de chaque jambe (sous l'entrejambe ; sous la robe, proportions).
legs = {}
for s in (1, -1):
    def ctr(z, s=s):
        p = tranche(z, 0.01, side=s, xmax=tw + 0.02)
        return p.mean(0) if len(p) > 20 else None
    zk, za = H * 0.275, H * 0.05
    kn, an = ctr(zk), ctr(za + 0.02)
    hip = np.array([s * 0.05 * H, 0.0, H * 0.505])
    low = ctr(H * 0.15)  # mollet, sous la robe
    if low is not None:
        kn = np.array([0.5 * low[0] + 0.5 * s * 0.052 * H, low[1] + 0.012, zk]) if (kn is None or not robin) else kn
    if kn is None:
        kn = np.array([s * 0.052 * H, 0.006, zk])
    if an is None:
        an = np.array([s * 0.054 * H, -0.01, za])
    kn[2], an[2] = zk, za
    if not robin or True:
        hip[0] = s * min(max(abs(kn[0]), 0.045 * H), 0.056 * H)
    # Pied : bout de la chaussure (point le plus en avant près du sol, de ce côté).
    f = co[(co[:, 2] < 0.06 * H) & (co[:, 0] * s > 0)]
    toe = f[np.argmax(f[:, 1])]
    heel_y = f[:, 1].min()
    ball = np.array([an[0], heel_y + 0.73 * (toe[1] - heel_y), 0.024 * k])
    toe_p = np.array([an[0], toe[1], 0.02 * k])
    legs[s] = dict(hip=hip, kn=kn, an=an, ball=ball, toe=toe_p)
# Tête : menton, centre du crâne.
head = co[co[:, 2] > H * 0.87]
head_c = np.array([0.0, np.median(head[:, 1]), H * 0.935])
chin = H * 0.875
neck_lo = H * 0.825
log('tronc', round(tw, 3), 'aisselle', round(arms[1]['pit'], 3), 'épaules', arms[1]['sh'].round(3), 'coude', arms[1]['el'].round(3), 'poignet', arms[1]['wr'].round(3))
log('hanche', legs[1]['hip'].round(3), 'genou', legs[1]['kn'].round(3), 'cheville', legs[1]['an'].round(3))

T = lambda v: tuple(float(x) for x in v)  # noqa: E731
waist = H * 0.6
chest = H * 0.69
BONES = [
    ('racine', (0, -0.1, 0.0), (0, 0.0, 0.0), None),
    ('bassin', (0, 0.0, H * 0.505), (0, 0.004, waist), 'racine'),
    ('colonne', (0, 0.004, waist), (0, 0.0, chest), 'bassin'),
    ('poitrine', (0, 0.0, chest), (0, -0.008, neck_lo), 'colonne'),
    ('cou', (0, -0.008, neck_lo), (0, head_c[1] - 0.01, chin + 0.01), 'poitrine'),
    ('tete', (0, head_c[1] - 0.01, chin + 0.01), (0, head_c[1], H * 0.99), 'cou'),
]
for s, nm in ((1, 'R'), (-1, 'L')):
    a, l = arms[s], legs[s]
    BONES += [
        (f'epaule.{nm}', (s * 0.03 * k, -0.006, neck_lo - 0.015), T(a['sh']), 'poitrine'),
        (f'bras.{nm}', T(a['sh']), T(a['el']), f'epaule.{nm}'),
        (f'avantbras.{nm}', T(a['el']), T(a['wr']), f'bras.{nm}'),
        (f'main.{nm}', T(a['wr']), T(a['wr'] + (a['tip'] - a['wr']) * 0.6), f'avantbras.{nm}'),
        (f'cuisse.{nm}', T(l['hip']), T(l['kn']), 'bassin'),
        (f'jambe.{nm}', T(l['kn']), T(l['an']), f'cuisse.{nm}'),
        (f'pied.{nm}', T(l['an']), T(l['ball']), f'jambe.{nm}'),
        (f'orteils.{nm}', T(l['ball']), T(l['toe']), f'pied.{nm}'),
    ]
if not robin:
    BONES.append(('cheveux', (0, head_c[1] - 0.06, H * 0.9), (0, head_c[1] - 0.07, H * 0.8), 'tete'))

if os.environ.get('REPERES'):
    for name, h, t, _ in BONES:
        for p, r in ((h, 0.012), (t, 0.008)):
            bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=p)
    red = bpy.data.materials.new('repere'); red.diffuse_color = (1, 0, 0, 1)
    for o in bpy.context.scene.objects:
        if o.type == 'MESH' and o is not body:
            o.data.materials.append(red)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'{PERSO}_reperes.glb'), export_format='GLB', export_yup=True)
    sys.exit(0)

# Allègement (les UV suivent).
n0 = sum(len(p.vertices) - 2 for p in me.polygons)
if n0 > TRI:
    d = body.modifiers.new('Allègement', 'DECIMATE')
    d.ratio = TRI / n0
    d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=d.name)
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
me.update()
log('triangles', n0, '→', sum(len(p.vertices) - 2 for p in me.polygons))
co = co_of()

# =============================================================================================
# Squelette.
arm = bpy.data.objects.new('Squelette', bpy.data.armatures.new('Squelette'))
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for name, h, t, parent in BONES:
    b = arm.data.edit_bones.new(name)
    b.head, b.tail = Vector(h), Vector(t)
    b.roll = 0
    if parent:
        b.parent = eb[parent]
        b.use_connect = (Vector(h) - eb[parent].tail).length < 1e-4
    eb[name] = b
bpy.ops.object.mode_set(mode='OBJECT')
log('squelette :', len(BONES), 'os')

def image_amont(sock):
    """Nœud image qui alimente une entrée (en remontant les nœuds intermédiaires)."""
    todo = [lk.from_node for lk in sock.links]
    while todo:
        n = todo.pop()
        if n.type == 'TEX_IMAGE':
            return n
        for inp in n.inputs:
            todo += [lk.from_node for lk in inp.links]
    return None


# Mains collées aux vêtements (Meshy soude les doigts à la robe quand ils la touchent) : on coupe les triangles qui
# relient la main au reste, sinon ils s'étirent en filaments quand le bras bouge.
def _d_seg(a_, b_):
    ba_ = b_ - a_
    t_ = np.clip(((co - a_) @ ba_) / (ba_ @ ba_), 0, 1)
    return np.linalg.norm(co - (a_ + np.outer(t_, ba_)), axis=1)


d_main = np.min([_d_seg(arms[s_]['wr'], arms[s_]['tip']) for s_ in (1, -1)], axis=0)
d_tronc = np.min([_d_seg(np.array(h_), np.array(t_)) for n_, h_, t_, _ in BONES if n_ in ('bassin', 'colonne')], axis=0)
main_v = d_main < 0.045 * k
autre_v = (d_main > 0.075 * k) & (d_tronc < np.abs(co[:, 0]) + 0.5)
pf = np.array([p_.vertices[:] for p_ in me.polygons], dtype=object)
cut = [i_ for i_, vs in enumerate(pf) if main_v[list(vs)].any() and autre_v[list(vs)].any()]
if cut:
    import bmesh  # noqa: E402
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i_] for i_ in cut], context='FACES_ONLY')
    bm.to_mesh(me)
    bm.free()
    me.update()
    co = co_of()
log('triangles main ↔ vêtement coupés :', len(cut))


# Poids : distance à chaque os (segment), puissance inverse, contraintes par côté et par région, puis lissage
# sur le maillage (voisinage des sommets) pour des plis doux aux articulations.
segs = {n: (np.array(h), np.array(t)) for n, h, t, _ in BONES if n != 'racine'}
names = list(segs)
nv = len(co)
D = np.empty((nv, len(names)))
for j, n in enumerate(names):
    a, b = segs[n]
    ba = b - a
    t = np.clip(((co - a) @ ba) / (ba @ ba), 0, 1)
    D[:, j] = np.linalg.norm(co - (a + np.outer(t, ba)), axis=1)
side_of = {n: (1 if n.endswith('.R') else -1 if n.endswith('.L') else 0) for n in names}
x = co[:, 0]
for j, n in enumerate(names):
    s = side_of[n]
    if s:
        D[x * s < -0.01, j] = np.inf                        # un os d'un côté ne prend pas l'autre côté
    if n.split('.')[0] in ('epaule', 'bras', 'avantbras', 'main'):
        # Les bras ne prennent ni la tête, ni les cheveux, ni le tronc sous l'aisselle.
        sh = arms[s]['sh']
        inner = np.abs(x) < abs(sh[0]) - 0.03 * k
        D[inner & (co[:, 2] > sh[2] - 0.02), j] = np.inf if n.split('.')[0] != 'epaule' else D[inner & (co[:, 2] > sh[2] - 0.02), j]
        D[(np.abs(x) < tw + 0.005) & (co[:, 2] < sh[2] - 0.08), j] = np.inf
    if n.split('.')[0] in ('cuisse', 'jambe', 'pied', 'orteils'):
        D[co[:, 2] > legs[1]['hip'][2] + 0.02, j] = np.inf  # rien au-dessus de la hanche (veste, boléro)
    if n == 'cheveux':
        D[:, j] = np.inf
# Distance le long de la surface (Dijkstra depuis les sommets les plus proches de chaque os) : une main posée près de
# la veste n'en prend pas le tissu, le chemin passe par l'épaule. Les petites pièces isolées gardent la distance directe.
from scipy.sparse import coo_matrix as _coo  # noqa: E402
from scipy.sparse.csgraph import dijkstra  # noqa: E402
ed = np.array([e_.vertices[:] for e_ in me.edges])
ln = np.linalg.norm(co[ed[:, 0]] - co[ed[:, 1]], axis=1)
G = _coo((np.r_[ln, ln], (np.r_[ed[:, 0], ed[:, 1]], np.r_[ed[:, 1], ed[:, 0]])), shape=(nv, nv)).tocsr()
for j, n in enumerate(names):
    a_, b_ = segs[n]
    seeds = set()
    for t_ in np.linspace(0, 1, 7):
        q_ = a_ + (b_ - a_) * t_
        dd = np.linalg.norm(co - q_, axis=1)
        seeds.update(np.argsort(dd)[:4].tolist())
    g = dijkstra(G, indices=sorted(seeds), min_only=True)
    finite = np.isfinite(D[:, j])
    bras_ = n.split('.')[0] in ('bras', 'avantbras', 'main')
    # Pièce non reliée à l'os : un os du bras n'y a aucune influence ; les autres gardent la distance directe.
    # (la peau d'un avant-bras, pièce à part sous la manche, reste au bras : seule la largeur du tronc est exclue).
    loin = np.where(bras_ & (np.abs(co[:, 0]) < tw + 0.01), np.inf, D[:, j])
    geo = np.where(np.isfinite(g), g + D[sorted(seeds), j].min(), loin)
    D[finite, j] = np.maximum(D[finite, j], geo[finite])
W = 1.0 / np.maximum(D, 0.004) ** 4
W[~np.isfinite(D)] = 0
# Pieds : les chaussures suivent le pied, pas le tibia.
W /= np.maximum(W.sum(1, keepdims=True), 1e-12)
# Voisinage
e = np.array([ed.vertices[:] for ed in me.edges])
from scipy.sparse import coo_matrix  # noqa: E402
A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(nv, nv)).tocsr()
deg = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
allowed = W > 0
allowed |= (A @ allowed.astype(float)) > 0  # un os peut s'étendre d'un anneau
for n_ in ('tete', 'cou'):
    pass
for it in range(int(os.environ.get('LISSAGE', '12'))):
    W = 0.5 * W + 0.5 * (A @ W) / deg[:, None]
    for j, n in enumerate(names):
        if not np.isfinite(D[:, j]).any():
            W[:, j] = 0
    W[~np.isfinite(D)] = 0
    W /= np.maximum(W.sum(1, keepdims=True), 1e-12)
# Jupe (Justine) : le tissu loin des jambes suit le bassin, et les cuisses de plus en plus vers l'ourlet, sans se
# déchirer quand une jambe avance (plus de poids du tibia ni du genou dans la jupe).
if not robin:
    j_b = names.index('bassin')
    hip_z = legs[1]['hip'][2]
    d_leg = np.minimum(D[:, names.index('cuisse.R')], D[:, names.index('cuisse.L')])
    d_leg = np.minimum(d_leg, np.minimum(D[:, names.index('jambe.R')], D[:, names.index('jambe.L')]))
    tissu = (co[:, 2] < hip_z - 0.02) & (co[:, 2] > H * 0.2) & (d_leg > 0.075 * k)
    hem_z = co[tissu, 2].min() if tissu.any() else H * 0.3
    # Couleur de chaque sommet (texture) : le boléro blanc n'est jamais de la jupe, même quand son bord descend.
    img = image_amont(next(n_ for n_ in me.materials[0].node_tree.nodes if n_.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
    bas = np.ones(nv, bool)
    if img is not None:
        iw, ih = img.image.size
        px = np.empty(iw * ih * 4, np.float32)
        img.image.pixels.foreach_get(px)
        px = px.reshape(ih, iw, 4)
        uvs = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers.active.data.foreach_get('uv', uvs)
        lv = np.empty(len(me.loops), np.int64)
        me.loops.foreach_get('vertex_index', lv)
        uvs = uvs.reshape(-1, 2)
        col = np.zeros((nv, 3))
        col[lv] = px[np.clip((uvs[:, 1] * (ih - 1)).astype(int), 0, ih - 1), np.clip((uvs[:, 0] * (iw - 1)).astype(int), 0, iw - 1), :3]
        mx, mn = col.max(1), col.min(1)
        blanc = (mx > 0.45) & ((mx - mn) / np.maximum(mx, 1e-6) < 0.14)
        bas = ~blanc
        log('sommets blancs (boléro) :', int(blanc.sum()))
    def d_seg(n_):
        a_, b_ = segs[n_]
        if n_.startswith('main'):
            b_ = arms[1 if n_.endswith('R') else -1]['tip']  # jusqu'au bout des doigts
        ba_ = b_ - a_
        t_ = np.clip(((co - a_) @ ba_) / (ba_ @ ba_), 0, 1)
        return np.linalg.norm(co - (a_ + np.outer(t_, ba_)), axis=1)
    d_bras = np.min([d_seg(f'{o_}.{c_}') for o_ in ('avantbras', 'main') for c_ in 'RL'], axis=0)
    bas &= d_bras > 0.08 * k                 # les mains pendent à côté de la robe : ce n'est pas de la jupe
    jupe = bas & (co[:, 2] < hip_z) & (co[:, 2] > hem_z - 0.01) & ((d_leg > 0.06 * k) | (co[:, 2] > legs[1]['kn'][2] + 0.12))
    u = np.clip((hip_z - 0.12 - co[:, 2]) / max(hip_z - 0.12 - hem_z, 0.1), 0, 1)
    u = 0.5 * u * u * (3 - 2 * u)
    side = np.clip(0.5 + co[:, 0] / 0.14, 0, 1)
    Wj = np.zeros_like(W)
    Wj[:, j_b] = 1 - u
    Wj[:, names.index('cuisse.R')] = u * side
    Wj[:, names.index('cuisse.L')] = u * (1 - side)
    W[jupe] = Wj[jupe]
    for it in range(4):  # raccord doux avec le reste
        W2 = 0.5 * W + 0.5 * (A @ W) / deg[:, None]
        W[~jupe] = W2[~jupe]
    log('jupe :', int(jupe.sum()), 'sommets, ourlet à', round(float(hem_z), 3), 'm')
# 4 influences au plus.
idx = np.argsort(-W, axis=1)[:, :4]
keep = np.zeros_like(W, bool)
np.put_along_axis(keep, idx, True, axis=1)
W = np.where(keep & (W > 0.01), W, 0)
W /= np.maximum(W.sum(1, keepdims=True), 1e-12)
for j, n in enumerate(names):
    g = body.vertex_groups.new(name=n)
    w = W[:, j]
    nz = np.nonzero(w > 0)[0]
    for val in np.unique(np.round(w[nz], 3)):
        ii = nz[np.round(w[nz], 3) == val].tolist()
        if val > 0:
            g.add(ii, float(val), 'REPLACE')
body.parent = arm
mod = body.modifiers.new('Squelette', 'ARMATURE')
mod.object = arm
log('poids calculés')

# Matière : couleur seule (la lumière du jeu fait le reste), texture réduite.
mat = me.materials[0]
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')


base = image_amont(bsdf.inputs['Base Color'])
if base is not None:
    for lk in list(bsdf.inputs['Base Color'].links):
        nt.links.remove(lk)
    nt.links.new(base.outputs['Color'], bsdf.inputs['Base Color'])
for inp in ('Metallic', 'Roughness', 'Normal'):
    for lk in list(bsdf.inputs[inp].links):
        nt.links.remove(lk)
for n in list(nt.nodes):
    if n.type == 'TEX_IMAGE' and (base is None or n.name != base.name):
        nt.nodes.remove(n)
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.85
if base is not None and base.image.size[0] > TEX:
    base.image.scale(TEX, TEX)
body.name = 'Personnage'
me.name = 'Personnage'
out = os.path.join(OUT, f'{PERSO}_{LOD}')
bpy.ops.wm.save_as_mainfile(filepath=out + '.blend')
bpy.ops.export_scene.gltf(filepath=out + '.glb', export_format='GLB', export_skins=True, export_morph=False,
                          export_image_format='WEBP', export_image_quality=88 if LOD == 'pc' else 80, export_yup=True)
log('export', out + '.glb', os.path.getsize(out + '.glb') // 1024, 'Ko')
