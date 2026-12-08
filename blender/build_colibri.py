"""Colibri à gorge rubis (mâle) : construction complète dans Blender, même méthode que la mésange.

Usage : LOD=pc|mobile python build_colibri.py   (crée out/colibri_{LOD}.blend)

Particularités anatomiques du colibri prises en compte :
  - bras et avant-bras très courts, main très longue : l'aile est presque entièrement faite de primaires ;
  - 10 primaires étroites et rigides, la plus externe la plus longue ; 6 secondaires courtes ; alule minuscule ;
  - poitrine profonde, cou très court, grosse tête, long bec droit et fin ;
  - pattes minuscules (le colibri ne marche pas) ;
  - queue fourchue de 10 rectrices pointues (mâle) ;
  - gorgerin rubis et dos vert : plumes à couleur structurelle (matériau « irisé »).
"""
import math
import os
import random
import sys
import time as _t

import bpy
import numpy as np
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(__file__))
import builder as B  # noqa: E402
import colibri as M  # noqa: E402
import textures as T  # noqa: E402

V = Vector
OUT = os.path.join(os.path.dirname(__file__), 'out')
LOD = os.environ.get('LOD', 'pc')
Q = {
    'pc': dict(rings=30, sections=50, subdiv=1, spacing=0.23, c_rows=3, c_cols=(-1, 0, 1), w_rows=8, w_rows_s=4,
               rachis=True, tile=(256, 512), eye=(24, 12), leg_sides=6, size=1.0),
    'mobile': dict(rings=20, sections=30, subdiv=1, spacing=0.36, c_rows=2, c_cols=(-1, 0, 1), w_rows=4, w_rows_s=2,
                   rachis=False, tile=(128, 256), eye=(14, 8), leg_sides=4, size=1.35),
}[LOD]
K = 0.45  # échelle des petits décalages de l'aile par rapport à la mésange
os.makedirs(OUT, exist_ok=True)
rnd = random.Random(11)
_T0 = _t.time()


def lap(msg):
    print(f'[{_t.time() - _T0:6.1f}s] {msg}', flush=True)


B.clean_scene()
root = B.new_collection(M.NOM)
c_corps = B.new_collection('Corps', root)
c_plumes = B.new_collection('Plumage', root)
c_ailes = B.new_collection('Ailes', root)
c_queue = B.new_collection('Queue', root)
c_tete = B.new_collection('Tête (bec, yeux)', root)
c_pattes = B.new_collection('Pattes', root)

# ---------------------------------------------------------------------------------------------
# Textures et matériaux
T.TILE_W, T.TILE_H = Q['tile']
UV = T.build_atlas(M.styles(), os.path.join(OUT, f'colibri_plumes_{LOD}'))
STYLES = {st.name: st for st in M.styles()}
T.iris_texture(os.path.join(OUT, 'colibri_iris.png'), iris='#1a120c')
_tex = [os.path.join(OUT, f'colibri_plumes_{LOD}_{k}.png') for k in ('couleur', 'normales', 'rugosite')]
mat_plume = B.mat_plumes('Plumes', *_tex)
mat_irise = B.mat_plumes('Plumes irisées', *_tex, irise=True)
mat_peau = B.mat_simple('Peau / sous-plumage', (1, 1, 1), rough=0.85, vertex=True)
mat_bec = B.mat_simple('Bec', (0.02, 0.02, 0.022), rough=0.28, coat=0.4)
mat_patte = B.mat_simple('Pattes', (0.03, 0.028, 0.026), rough=0.5, coat=0.15)
mat_griffe = B.mat_simple('Griffes', (0.015, 0.013, 0.012), rough=0.25, coat=0.5)
mat_oeil = B.mat_oeil('Œil', os.path.join(OUT, 'colibri_iris.png'))
mat_paupiere = B.mat_simple('Paupière', (0.03, 0.03, 0.03), rough=0.6)
lap('textures')

# ---------------------------------------------------------------------------------------------
# Squelette (repos : ailes déployées, pattes posées). Bras court, main longue.
H0, H1 = V((0.62, 0.45, 0.5)), V((1.0, 0.2, 0.55))
U1 = V((1.52, 0.42, 0.58))
M1 = V((2.2, 0.36, 0.58))
D1 = V((2.55, 0.3, 0.57))
ANKLE, FOOT = V((0.3, 0.05, -0.86)), V((0.31, 0.12, -1.2))
bones = [
    ('racine', (0, -0.5, 0), (0, 0.5, 0), None),
    ('corps', (0, -1.7, 0.1), (0, 1.0, 0.2), 'racine'),
    ('tete', (0, 1.05, 0.55), (0, 2.1, 0.8), 'corps'),
    ('queue', (0, -1.9, 0.24), (0, -3.0, 0.2), 'corps'),
]
for side, sx in (('R', 1), ('L', -1)):
    f = lambda p: (p.x * sx, p.y, p.z)  # noqa: E731
    bones += [
        (f'humerus.{side}', f(H0), f(H1), 'corps'),
        (f'avantbras.{side}', f(H1), f(U1), f'humerus.{side}'),
        (f'main.{side}', f(U1), f(M1), f'avantbras.{side}'),
        (f'doigt.{side}', f(M1), f(D1), f'main.{side}'),
        (f'cuisse.{side}', (0.26 * sx, -0.1, -0.45), f(ANKLE), 'corps'),
        (f'tarse.{side}', f(ANKLE), f(FOOT), f'cuisse.{side}'),
        (f'pied.{side}', f(FOOT), (0.31 * sx, 0.5, -1.22), f'tarse.{side}'),
    ]
arm = B.armature(bones, root)
lap('squelette')

# ---------------------------------------------------------------------------------------------
# Corps
corps = B.body_mesh(M.PROFIL, rings=Q['rings'], sections=Q['sections'], subdiv=Q['subdiv'], couleur=M.couleur_zone,
                    coll=c_corps, material=mat_peau, relief=0.015)


def poids_corps(p):
    y = p[1]
    if y > 0.95:
        w = min(1, (y - 0.95) / 0.35)
        return {'tete': w, 'corps': 1 - w}
    if y < -1.75:
        w = min(1, (-1.75 - y) / 0.2)
        return {'queue': w, 'corps': 1 - w}
    return {'corps': 1.0}


_buckets = {}
for vtx in corps.data.vertices:
    for k, w in poids_corps(np.array(vtx.co)).items():
        _buckets.setdefault((k, round(w, 2)), []).append(vtx.index)
for (k, w), idx in _buckets.items():
    (corps.vertex_groups.get(k) or corps.vertex_groups.new(name=k)).add(idx, w, 'REPLACE')
B.skin(corps, arm)
lap('corps')

# ---------------------------------------------------------------------------------------------
# Plumes de contour : mates (flancs, ventre) et irisées (gorgerin, calotte, dos)


def exclure(p):
    pe = np.array(p)
    for sx in (1, -1):
        if np.linalg.norm(pe - M.OEIL * np.array([sx, 1, 1])) < 0.2:
            return True
    if pe[1] > 1.98 and abs(pe[0]) < 0.2 and 0.6 < pe[2] < 1.0:
        return True  # base du bec
    return False


points = B.sample_surface(corps, lambda p, n: M.taille_contour(p, n) * Q['spacing'] * Q['size'], seed=5, exclude=exclure, density=0.0008)
lap('echantillonnage')
mb_mat, mb_irise = B.MeshBuilder(), B.MeshBuilder()
n_irise = 0
for p, nrm in points:
    p, nrm = V(p), V(nrm)
    pa, na = np.array(p), np.array(nrm)
    L = M.taille_contour(pa, na) * rnd.uniform(0.8, 1.25) * Q['size']
    head = pa[1] > 0.95
    gorge = M.zone_gorge(pa)
    flow = V((0, -1, 0)) + V((0, 0, -1)) * 0.35 * min(1, abs(nrm.x))
    if gorge:
        flow = V((0, -0.6, -1))  # gorgerin : écailles qui descendent vers la poitrine
    flow = (flow - nrm * flow.dot(nrm)).normalized()
    flow.rotate(Matrix.Rotation(math.radians(rnd.uniform(-14, 14)), 3, nrm))
    lift = -math.radians(rnd.uniform(1, 4))
    d = (flow * math.cos(lift) + nrm * math.sin(lift)).normalized()
    style = 'gorge' if gorge else ('contour_fin' if head else 'contour')
    W = L * (0.95 if gorge else 0.78)
    verts, faces, uvs = B.feather_geometry(L, W, UV[style], bend=-0.12 if gorge else -0.2, fold=-0.03,
                                           twist=rnd.uniform(-0.12, 0.12), rows=Q['c_rows'], cols=Q['c_cols'],
                                           side_curve=rnd.uniform(-0.04, 0.04))
    mir = rnd.random() < 0.5
    rot, org = B.frame(p + nrm * 0.025, d, nrm, mirror=mir)
    if mir:
        faces = [tuple(reversed(fc)) for fc in faces]
    tip = pa + np.array(d) * L * 0.7
    col = M.couleur_zone(tip, na) * rnd.uniform(0.95, 1.05)
    nn = (nrm * 0.92 + d * 0.08).normalized()
    target = mb_irise if M.irise(tip, na) else mb_mat
    n_irise += target is mb_irise
    target.add(B.place(verts, rot, org), faces, uvs, col=(*np.clip(col, 0, 1), 1), group=poids_corps(pa), normal=nn)
for mbx, name, mat in ((mb_mat, 'Plumes de contour', mat_plume), (mb_irise, 'Plumes de contour irisées', mat_irise)):
    o = mbx.build(name, mat, c_plumes)
    o.visible_shadow = False
    B.skin(o, arm)
print('plumes de contour :', len(points), 'dont irisées :', n_irise)
lap('plumage')

# ---------------------------------------------------------------------------------------------
# Ailes, avec position « repliée » (clé de forme aile_repliee)
UP = V((0, 0, 1))
FOLD_UP = V((1, 0, 0.8)).normalized()
FOLD_DIR = V((-0.22, -1, -0.03)).normalized()  # repliées sur le dos, pointes croisées au-dessus de la queue
S_, E_, W_ = V((0.62, 0.45, 0.5)), V((0.76, -0.15, 0.42)), V((0.84, 0.36, 0.47))
Mf_, Df_ = V((0.88, -0.2, 0.51)), V((0.88, -0.52, 0.53))
SEG = {'humerus': (H0, H1), 'avantbras': (H1, U1), 'main': (U1, M1), 'doigt': (M1, D1)}
SEG_F = {'humerus': (S_, E_), 'avantbras': (E_, W_), 'main': (W_, Mf_), 'doigt': (Mf_, Df_)}


def lerp(a, b, t):
    return a + (b - a) * t


def along(bone, t, folded=False):
    seg = (SEG_F if folded else SEG)[bone]
    return lerp(seg[0], seg[1], t)


def dir_angle(deg, z=0.0):
    a = math.radians(deg)  # 0° = vers l'arrière, 90° = vers l'extérieur
    return V((math.sin(a), -math.cos(a), z)).normalized()


feathers = []
# Primaires P1…P10 : la plus externe est la plus longue (aile pointue en lame de sabre).
P_LEN = [1.75, 1.9, 2.05, 2.2, 2.35, 2.5, 2.65, 2.8, 2.95, 3.05]
P_W = [0.5, 0.5, 0.49, 0.48, 0.47, 0.46, 0.45, 0.44, 0.42, 0.4]
for i in range(10):
    bone, t = ('main', 0.06 + i * 0.18) if i < 6 else ('doigt', 0.12 + (i - 6) * 0.26)
    ang = 16 + 54 * (i / 9) ** 1.1
    feathers.append(dict(style='primaire' if i < 7 else 'primaire_ext', bone=bone, t=t, ang=ang, L=P_LEN[i], W=P_W[i],
                         z=-0.012 * K * i, bend=0.05, fold=0.05, twist=-0.1 - 0.015 * i, rachis=0.024 * K * 1.3,
                         fz=0.012 * K * (9 - i), fspread=-1.5 + i * 0.35, kind='P', i=i))
# Secondaires S1…S6 (courtes) et deux tertiaires
S_LEN = [1.35, 1.31, 1.27, 1.23, 1.19, 1.14, 1.0, 0.9]
for i in range(8):
    if i < 6:
        bone, t, ang = 'avantbras', 0.95 - i * 0.16, 10 - i * 2.5
    else:
        bone, t, ang = 'humerus', 0.85 - (i - 6) * 0.3, -8 - (i - 6) * 6
    feathers.append(dict(style='secondaire', bone=bone, t=t, ang=ang, L=S_LEN[i], W=0.55, z=0.012 * K * (i + 1),
                         bend=0.05, fold=0.07, twist=0.0, rachis=0.022 * K, fz=(0.13 + 0.012 * i) * K,
                         fspread=-1 + i * 0.3, kind='S', i=i))
# Grandes couvertures et couvertures primaires
for f in list(feathers):
    if f['kind'] == 'S':
        feathers.append(dict(style='couverture', bone=f['bone'], t=f['t'], ang=f['ang'] + 2, L=f['L'] * 0.5, W=0.42,
                             z=0.09 * K + f['z'], fwd=0.32 * K, bend=0.1, fold=0.1, twist=0, rachis=0.02 * K,
                             fz=(0.33 + 0.01 * f['i']) * K, fspread=f['fspread'], kind='GC', i=f['i']))
    if f['kind'] == 'P' and f['i'] < 9:
        feathers.append(dict(style='couverture', bone=f['bone'], t=f['t'], ang=f['ang'] - 2, L=f['L'] * 0.3, W=0.32,
                             z=0.08 * K + f['z'], fwd=0.25 * K, bend=0.1, fold=0.1, twist=-0.1, rachis=0.018 * K,
                             fz=(0.3 + 0.01 * (9 - f['i'])) * K, fspread=f['fspread'], kind='PC', i=f['i']))
# Moyennes couvertures
for k in range(12):
    t = k / 11
    bone, tt = ('avantbras', 0.1 + t * 0.85) if k < 9 else ('main', (k - 9) * 0.3)
    feathers.append(dict(style='couverture', bone=bone, t=tt, ang=8 + 10 * t, L=0.55, W=0.36, z=0.16 * K, fwd=0.62 * K,
                         bend=0.14, fold=0.12, twist=0, rachis=0.0, fz=0.4 * K, fspread=0, kind='MC', i=k))
# Petites couvertures (bord d'attaque) : vert sombre près de l'épaule, brun-gris vers la main
for row in range(3):
    for bone, n in (('humerus', 4), ('avantbras', 6), ('main', 6)):
        for k in range(n):
            t = (k + 0.5 * (row % 2)) / n
            tint = M.VERT_FONCE * 0.8 + M.BRUN_GRIS * 0.2 if bone != 'main' else M.BRUN_GRIS * 1.1
            feathers.append(dict(style='contour', bone=bone, t=t, ang=14 + rnd.uniform(-6, 6), L=0.3 - 0.04 * row, W=0.24,
                                 z=(0.2 + 0.02 * row) * K, fwd=(0.82 + 0.17 * row) * K, bend=0.18, fold=0.12, twist=0,
                                 rachis=0.0, fz=(0.44 + 0.01 * row) * K, fspread=0, kind='LC', i=k, tint=tint))
# Alule minuscule
feathers.append(dict(style='couverture', bone='main', t=0.05, ang=92, L=0.42, W=0.18, z=0.2 * K, fwd=0.85 * K,
                     bend=0.05, fold=0.05, twist=0, rachis=0.0, fz=0.46 * K, fspread=0, kind='AL', i=0))
# Sous-alaires (gris)
for row in range(2):
    for bone, n in (('humerus', 3), ('avantbras', 6), ('main', 6)):
        for k in range(n):
            t = (k + 0.5) / n
            feathers.append(dict(style='sous_alaire', bone=bone, t=t, ang=6 + rnd.uniform(-4, 4), L=0.75 - 0.2 * row, W=0.38,
                                 z=(-0.07 - 0.03 * row) * K, fwd=(0.35 + 0.3 * row) * K, bend=-0.05, fold=-0.06, twist=0,
                                 rachis=0.0, fz=-0.06 * K, fspread=0, kind='UC', i=k, up=-1))
# Scapulaires vertes (épaule)
for k in range(6):
    feathers.append(dict(style='contour', bone='humerus', t=0.05 + k * 0.13, ang=-18 + 3 * k, L=0.85 - 0.04 * k, W=0.52,
                         z=(0.3 + 0.015 * k) * K, fwd=-0.05 * K, bend=0.12, fold=0.1, twist=0, rachis=0.0, fz=0.5 * K,
                         fspread=-5, kind='SC', i=k, tint=M.VERT))


def wing_feather(f):
    bone = f['bone']
    seg = SEG[bone]
    bone_dir = (seg[1] - seg[0]).normalized()
    lead = UP.cross(bone_dir).normalized()
    if lead.y < 0:
        lead = -lead
    base = along(bone, f['t']) + lead * f.get('fwd', 0.0) + V((0, 0, f['z']))
    d = dir_angle(f['ang'], -0.05)
    up = UP * f.get('up', 1)
    st = STYLES[f['style']]
    w_mesh = f['W'] * 2 / (st.inner + st.outer)
    rows = Q['w_rows'] if f['L'] > 1.0 else Q['w_rows_s']
    rach = f['rachis'] if Q['rachis'] else 0.0
    cols = (-1, 0, 1) if LOD == 'mobile' else (-1, -0.5, 0, 0.5, 1)
    verts, faces, uvs = B.feather_geometry(f['L'], w_mesh, UV[f['style']], bend=f['bend'], fold=f['fold'], twist=f['twist'],
                                           rows=rows, rachis_r=rach, cols=cols)
    fverts, _, _ = B.feather_geometry(f['L'], w_mesh, UV[f['style']], bend=f['bend'] + 0.06, fold=f['fold'] + 0.05,
                                      twist=f['twist'] * 0.3, rows=rows, rachis_r=rach, cols=cols, side_curve=-0.04)
    rot, org = B.frame(base, d, up, mirror=True)
    rest = B.place(verts, rot, org)
    fbase = along(bone, f['t'], folded=True) + FOLD_UP * f['fz'] + V((0, 0, 0.02 * f.get('fwd', 0)))
    fd = FOLD_DIR.copy()
    fd.rotate(Matrix.Rotation(math.radians(f['fspread']), 3, FOLD_UP))
    frot, forg = B.frame(fbase, fd, FOLD_UP * f.get('up', 1), mirror=True)
    return rest, B.place(fverts, frot, forg), faces, uvs


def mirror(pts):
    return [(-x, y, z) for (x, y, z) in pts]


for side, sx in (('R', 1), ('L', -1)):
    mb = B.MeshBuilder()
    for f in feathers:
        rest, folded, faces, uvs = wing_feather(f)
        if sx < 0:
            rest, folded = mirror(rest), mirror(folded)
            faces = [tuple(reversed(fc)) for fc in faces]
        tint = f.get('tint')
        col = (*tint, 1) if tint is not None else (1, 1, 1, 1)
        group = f"{f['bone']}.{side}"
        if f['kind'] == 'SC':
            group = {f'humerus.{side}': 0.5, 'corps': 0.5}
        mb.add(rest, faces, uvs, col=col, group=group, morph=folded)
    obj = mb.build(f'Aile {"droite" if side == "R" else "gauche"}', mat_plume, c_ailes)
    B.skin(obj, arm)
print('plumes par aile :', len(feathers))

# Membrane alaire (patagium)
for side, sx in (('R', 1), ('L', -1)):
    vs, fs, gs, fvs = [], [], [], []
    for bone in ('humerus', 'avantbras', 'main'):
        a, b = SEG[bone]
        n = 4
        for k in range(n + 1):
            t = k / n
            p = lerp(a, b, t)
            lead = UP.cross((b - a).normalized()).normalized()
            if lead.y < 0:
                lead = -lead
            row = [p + lead * 0.22 * K + V((0, 0, 0.12 * K)), p + V((0, 0, 0.16 * K)), p - lead * 0.6 * K + V((0, 0, 0.1 * K))]
            base = len(vs)
            fp = along(bone, t, folded=True)
            frow = [fp + FOLD_UP * 0.01, fp, fp - FOLD_UP * 0.04]
            for q, fq in zip(row, frow):
                vs.append((q.x * sx, q.y, q.z))
                fvs.append((fq.x * sx, fq.y, fq.z))
                gs.append(f'{bone}.{side}')
            if k < n:
                for c in range(2):
                    a0 = base + c
                    fc = (a0, a0 + 1, a0 + 4, a0 + 3)
                    fs.append(fc if sx > 0 else tuple(reversed(fc)))
    mbm = B.MeshBuilder()
    mbm.verts, mbm.faces, mbm.groups, mbm.morph = vs, fs, gs, fvs
    mbm.uvs = [(0.5, 0.5)] * (len(fs) * 4)
    mbm.cols = [(*M.BRUN_GRIS, 1)] * len(vs)
    B.skin(mbm.build(f'Membrane alaire {side}', mat_peau, c_ailes), arm)
lap('ailes')

# ---------------------------------------------------------------------------------------------
# Queue fourchue : 10 rectrices (les externes plus longues et pointues), sus- et sous-caudales
mb = B.MeshBuilder()
PYG = V((0, -1.88, 0.24))
for k in range(10):
    u = (k + 0.5) / 10 * 2 - 1
    ax = abs(u)
    L = 1.95 + 0.8 * ax ** 1.6
    ang = u * 11
    d = V((math.sin(math.radians(ang)), -math.cos(math.radians(ang)), -0.05)).normalized()
    base = PYG + V((u * 0.26, 0.08 * ax, -0.01 * ax - 0.008 * (5 - abs(k - 4.5))))
    centrale = k in (4, 5)
    style = 'rectrice_centrale' if centrale else 'rectrice'
    st = STYLES[style]
    w_vis = 0.44 if centrale else 0.4 - 0.05 * ax
    verts, faces, uvs = B.feather_geometry(L, w_vis * 2 / (st.inner + st.outer), UV[style], bend=0.04, fold=0.06,
                                           twist=0.08 * u, rows=Q['w_rows'], rachis_r=0.011 if Q['rachis'] else 0.0)
    rot, org = B.frame(base, d, V((0, 0, 1)), mirror=(u > 0))
    mb.add(B.place(verts, rot, org), faces, uvs, group='queue')
for k in range(6):  # sus-caudales vertes
    u = (k + 0.5) / 6 * 2 - 1
    d = V((u * 0.25, -1, -0.12)).normalized()
    verts, faces, uvs = B.feather_geometry(0.95 - 0.12 * abs(u), 0.42, UV['contour'], bend=0.12, fold=0.12, rows=Q['w_rows_s'])
    rot, org = B.frame(V((u * 0.22, -1.68, 0.42)), d, V((0, 0.15, 1)), mirror=u > 0)
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*M.VERT_BRONZE, 1), group={'queue': 0.6, 'corps': 0.4})
for k in range(5):  # sous-caudales blanchâtres
    u = (k + 0.5) / 5 * 2 - 1
    d = V((u * 0.3, -1, 0.05)).normalized()
    verts, faces, uvs = B.feather_geometry(0.9, 0.45, UV['contour'], bend=-0.08, fold=-0.1, rows=Q['w_rows_s'])
    rot, org = B.frame(V((u * 0.22, -1.62, -0.04)), d, V((0, 0.1, -1)), mirror=u < 0)
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*(M.BLANC * 0.92), 1), group={'queue': 0.5, 'corps': 0.5})
B.skin(mb.build('Queue', mat_plume, c_queue), arm)
lap('queue')

# ---------------------------------------------------------------------------------------------
# Bec : long, droit, fin (mandibules supérieure et inférieure)


def loft_tube(sections, sides=12):
    vs, fs = [], []
    for (c, a, b, half) in sections:
        for k in range(sides):
            th = 2 * math.pi * k / sides
            x, z = math.cos(th) * a, math.sin(th) * b
            if half == 'top' and z < 0:
                z *= 0.15
            if half == 'bottom' and z > 0:
                z *= 0.15
            vs.append(tuple(c + V((x, 0, z))))
    n = len(sections)
    for i in range(n - 1):
        for k in range(sides):
            a = i * sides + k
            b = i * sides + (k + 1) % sides
            fs.append((a, b, b + sides, a + sides))
    tip = len(vs)
    vs.append(tuple(sections[-1][0] + V((0, 0.01, 0))))
    last = (n - 1) * sides
    for k in range(sides):
        fs.append((last + k, last + (k + 1) % sides, tip))
    return vs, fs


y0, y1, zb = M.BEC
secs_up, secs_lo = [], []
NS = 14 if LOD == 'pc' else 8
for i in range(NS + 1):
    t = i / NS
    y = y0 + t * (y1 - y0)
    zc = zb - 0.07 * t ** 2  # très légèrement arqué
    secs_up.append((V((0, y, zc + 0.012)), 0.12 * (1 - t) ** 0.6 + 0.012, 0.085 * (1 - t) ** 0.6 + 0.01, 'top'))
    t2 = t * 0.985
    secs_lo.append((V((0, y0 + t2 * (y1 - y0), zb - 0.07 * t2 ** 2 - 0.012)), 0.11 * (1 - t2) ** 0.6 + 0.01,
                    0.075 * (1 - t2) ** 0.6 + 0.008, 'bottom'))
for name, secs in (('Bec supérieur', secs_up), ('Bec inférieur', secs_lo)):
    vs, fs = loft_tube(secs, sides=12 if LOD == 'pc' else 8)
    mbk = B.MeshBuilder()
    mbk.verts, mbk.faces = vs, fs
    mbk.uvs = [(0.5, 0.5)] * (len(fs) * 4)
    mbk.cols = [(1, 1, 1, 1)] * len(vs)
    mbk.groups = ['tete'] * len(vs)
    B.skin(mbk.build(name, mat_bec, c_tete), arm)

# ---------------------------------------------------------------------------------------------
# Yeux : grands, noirs, cornée brillante, fin cercle palpébral


def reparent(o, coll):
    for cc in o.users_collection:
        cc.objects.unlink(o)
    coll.objects.link(o)
    mw = o.matrix_world.copy()
    o.parent, o.parent_type, o.parent_bone = arm, 'BONE', 'tete'
    o.matrix_world = mw


for sx in (1, -1):
    c = V(M.OEIL)
    c.x *= sx
    axis = V((sx * 0.9, 0.42, 0.08)).normalized()
    bpy.ops.mesh.primitive_uv_sphere_add(radius=M.R_OEIL, segments=Q['eye'][0], ring_count=Q['eye'][1], location=c)
    o = bpy.context.active_object
    o.name = 'Œil'
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    me = o.data
    uvl = me.uv_layers.active
    for poly in me.polygons:
        for li in poly.loop_indices:
            q = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (0.5 + q.x / (2.05 * M.R_OEIL), 0.5 + q.y / (2.05 * M.R_OEIL))
    me.materials.append(mat_oeil)
    bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=M.R_OEIL * 0.97, minor_radius=0.022, major_segments=Q['eye'][0],
                                     minor_segments=6, location=c + axis * 0.06)
    t = bpy.context.active_object
    t.name = 'Paupière'
    t.rotation_mode = 'QUATERNION'
    t.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    t.data.materials.append(mat_paupiere)
    bpy.ops.object.shade_smooth()
    reparent(o, c_tete)
    reparent(t, c_tete)

# ---------------------------------------------------------------------------------------------
# Pattes minuscules : tarse court en partie emplumé, 3 doigts avant + hallux, griffes fines


def tube_along(points, radii, sides=8, scutes=0.0):
    vs, fs = [], []
    n = len(points)
    for i, (p, r) in enumerate(zip(points, radii)):
        d = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a).normalized()
        for k in range(sides):
            th = 2 * math.pi * k / sides
            rr = r * (1 + scutes * (0.5 + 0.5 * math.cos(i * math.pi)))
            vs.append(tuple(p + (a * math.cos(th) + b * math.sin(th)) * rr))
    for i in range(n - 1):
        for k in range(sides):
            a0 = i * sides + k
            b0 = i * sides + (k + 1) % sides
            fs.append((a0, b0, b0 + sides, a0 + sides))
    tip = len(vs)
    vs.append(tuple(points[-1] + (points[-1] - points[-2]).normalized() * radii[-1] * 0.8))
    last = (n - 1) * sides
    for k in range(sides):
        fs.append((last + k, last + (k + 1) % sides, tip))
    return vs, fs


for side, sx in (('R', 1), ('L', -1)):
    ankle = V((ANKLE.x * sx, ANKLE.y, ANKLE.z))
    foot = V((FOOT.x * sx, FOOT.y, FOOT.z))
    mbp, mbg = B.MeshBuilder(), B.MeshBuilder()
    pts = [lerp(ankle, foot, i / 8) for i in range(9)]
    vs, fs = tube_along(pts, [0.045 - 0.01 * i / 8 for i in range(9)], sides=Q['leg_sides'] + 2, scutes=0.05)
    mbp.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'tarse.{side}')
    toes = [((0.35 * sx, 1, -0.05), 0.36), ((0.0, 1, -0.05), 0.44), ((-0.38 * sx, 1, -0.05), 0.34), ((0.05 * sx, -1, -0.03), 0.32)]
    for (dx, L) in toes:
        d = V(dx).normalized()
        pts = [foot + d * L * (i / 8) + V((0, 0, -0.03 * math.sin(i / 8 * math.pi))) for i in range(9)]
        vs, fs = tube_along(pts, [0.026 * (1 - 0.35 * i / 8) for i in range(9)], sides=Q['leg_sides'])
        mbp.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'pied.{side}')
        cpts = [pts[-1] + d * 0.13 * (i / 6) + V((0, 0, -0.08 * (i / 6) ** 2)) for i in range(7)]
        vs, fs = tube_along(cpts, [0.018 * (1 - i / 6) + 0.002 for i in range(7)], sides=Q['leg_sides'])
        mbg.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'pied.{side}')
    for mbx, name, mat in ((mbp, f'Patte {side}', mat_patte), (mbg, f'Griffes {side}', mat_griffe)):
        mbx.uvs = [(0.5, 0.5)] * sum(len(fc) for fc in mbx.faces)
        B.skin(mbx.build(name, mat, c_pattes), arm)

lap('fin')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f'colibri_{LOD}.blend'))
print(f'OK : out/colibri_{LOD}.blend')
