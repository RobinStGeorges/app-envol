"""Mésange bleue de référence : construction complète dans Blender.

Usage : python build_mesange.py   (crée out/mesange.blend et out/mesange.glb)
"""
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(__file__))
import builder as B  # noqa: E402
import mesange as M  # noqa: E402
import textures as T  # noqa: E402

V = Vector
OUT = os.path.join(os.path.dirname(__file__), 'out')
# Niveau de détail : 'pc' (jeu sur ordinateur, ~50 000 triangles) ou 'mobile' (téléphone, ~15 000 triangles).
LOD = os.environ.get('LOD', 'pc')
Q = {
    'pc': dict(rings=30, sections=50, subdiv=1, spacing=0.23, c_rows=3, c_cols=(-1, 0, 1), w_rows=8, w_rows_s=4,
               rachis=True, tile=(256, 512), eye=(24, 12), leg_sides=8, size=1.0),
    'mobile': dict(rings=20, sections=30, subdiv=1, spacing=0.36, c_rows=2, c_cols=(-1, 0, 1), w_rows=4, w_rows_s=2,
                   rachis=False, tile=(128, 256), eye=(14, 8), leg_sides=5, size=1.35),
}[LOD]
os.makedirs(OUT, exist_ok=True)
rnd = random.Random(7)
import time as _t
_T0 = _t.time()
def lap(msg):
    print(f'[{_t.time() - _T0:6.1f}s] {msg}', flush=True)

B.clean_scene()
scene = bpy.context.scene
root = B.new_collection('Mésange bleue')
c_corps = B.new_collection('Corps', root)
c_plumes = B.new_collection('Plumage', root)
c_ailes = B.new_collection('Ailes', root)
c_queue = B.new_collection('Queue', root)
c_tete = B.new_collection('Tête (bec, yeux)', root)
c_pattes = B.new_collection('Pattes', root)

# ---------------------------------------------------------------------------------------------
# Textures et matériaux
T.TILE_W, T.TILE_H = Q['tile']
UV = T.build_atlas(M.styles(), os.path.join(OUT, f'plumes_{LOD}'))
STYLES = {st.name: st for st in M.styles()}
T.iris_texture(os.path.join(OUT, 'iris.png'), iris='#3b2416')
mat_plume = B.mat_plumes('Plumes', os.path.join(OUT, f'plumes_{LOD}_couleur.png'), os.path.join(OUT, f'plumes_{LOD}_normales.png'),
                         os.path.join(OUT, f'plumes_{LOD}_rugosite.png'))
mat_peau = B.mat_simple('Peau / sous-plumage', (1, 1, 1), rough=0.85, vertex=True)
mat_bec = B.mat_simple('Bec', (0.035, 0.038, 0.045), rough=0.32, coat=0.3)
mat_patte = B.mat_simple('Pattes', (0.06, 0.075, 0.1), rough=0.5, coat=0.15)
mat_griffe = B.mat_simple('Griffes', (0.02, 0.018, 0.016), rough=0.25, coat=0.5)
mat_oeil = B.mat_oeil('Œil', os.path.join(OUT, 'iris.png'))
mat_paupiere = B.mat_simple('Paupière', (0.04, 0.045, 0.06), rough=0.6)

# ---------------------------------------------------------------------------------------------
lap('textures')
# Squelette (au repos : ailes déployées, pattes posées)
H0, H1 = V((1.05, 0.95, 0.78)), V((2.55, 0.35, 0.86))
U1 = V((4.75, 0.85, 0.95))
M1 = V((6.15, 0.55, 0.95))
D1 = V((6.85, 0.40, 0.93))
bones = [
    ('racine', (0, -0.5, 0), (0, 0.5, 0), None),
    ('corps', (0, -2.6, 0.1), (0, 1.5, 0.2), 'racine'),
    ('tete', (0, 1.75, 0.7), (0, 3.4, 1.05), 'corps'),
    ('queue', (0, -3.15, 0.36), (0, -4.6, 0.3), 'corps'),
]
for side, sx in (('R', 1), ('L', -1)):
    f = lambda p: (p.x * sx, p.y, p.z)  # noqa: E731
    bones += [
        (f'humerus.{side}', f(H0), f(H1), 'corps'),
        (f'avantbras.{side}', f(H1), f(U1), f'humerus.{side}'),
        (f'main.{side}', f(U1), f(M1), f'avantbras.{side}'),
        (f'doigt.{side}', f(M1), f(D1), f'main.{side}'),
        (f'cuisse.{side}', (0.5 * sx, -0.2, -0.7), (0.6 * sx, 0.15, -1.55), 'corps'),
        (f'tarse.{side}', (0.6 * sx, 0.15, -1.55), (0.62 * sx, 0.3, -3.0), f'cuisse.{side}'),
        (f'pied.{side}', (0.62 * sx, 0.3, -3.0), (0.62 * sx, 1.1, -3.05), f'tarse.{side}'),
    ]
arm = B.armature(bones, root)

# ---------------------------------------------------------------------------------------------
lap('squelette')
# Corps (sous-plumage sculpté) : la silhouette continue tête-cou-poitrine
corps = B.body_mesh(M.PROFIL, rings=Q['rings'], sections=Q['sections'], subdiv=Q['subdiv'], couleur=M.couleur_zone, coll=c_corps, material=mat_peau)


def poids_corps(p):
    y = p[1]
    if y > 1.6:
        w = min(1, (y - 1.6) / 0.6)
        return {'tete': w, 'corps': 1 - w}
    if y < -3.0:
        w = min(1, (-3.0 - y) / 0.3)
        return {'queue': w, 'corps': 1 - w}
    return {'corps': 1.0}


_buckets = {}
for vtx in corps.data.vertices:
    for k, w in poids_corps(np.array(vtx.co)).items():
        _buckets.setdefault((k, round(w, 2)), []).append(vtx.index)
for (k, w), idx in _buckets.items():
    (corps.vertex_groups.get(k) or corps.vertex_groups.new(name=k)).add(idx, w, 'REPLACE')
B.skin(corps, arm)

# ---------------------------------------------------------------------------------------------
lap('corps')
# Plumes de contour : plus d'un millier de petites plumes qui suivent le sens du plumage


def exclure(p):
    pe = np.array(p)
    for sx in (1, -1):
        eye = M.OEIL * np.array([sx, 1, 1])
        if np.linalg.norm(pe - eye) < 0.33:
            return True
    if pe[1] > 3.5 and abs(pe[0]) < 0.4 and 0.65 < pe[2] < 1.25:
        return True  # base du bec
    return False


def espacement(p, n):
    return M.taille_contour(p, n) * Q['spacing'] * Q['size']


lap('AVANT echantillonnage')
points = B.sample_surface(corps, espacement, seed=5, exclude=exclure)
lap('echantillonnage')
mb = B.MeshBuilder()
for p, nrm in points:
    p, nrm = V(p), V(nrm)
    pa = np.array(p)
    L = M.taille_contour(pa, np.array(nrm)) * rnd.uniform(0.8, 1.25) * Q['size']
    head = pa[1] > 1.75
    # Sens du plumage : vers l'arrière, un peu vers le bas sur les flancs ; du bec vers la nuque sur la tête.
    flow = V((0, -1, 0)) + V((0, 0, -1)) * 0.35 * min(1, abs(nrm.x))
    flow = (flow - nrm * flow.dot(nrm)).normalized()
    flow.rotate(Matrix.Rotation(math.radians(rnd.uniform(-16, 16)), 3, nrm))  # casse l'alignement en rangées
    lift = -math.radians(rnd.uniform(1, 4))  # base posée sur la peau, plume couchée
    d = (flow * math.cos(lift) + nrm * math.sin(lift)).normalized()
    style = 'contour_fin' if head else 'contour'
    verts, faces, uvs = B.feather_geometry(L, L * 0.78, UV[style], bend=-0.2, fold=-0.04, twist=rnd.uniform(-0.12, 0.12),
                                           rows=Q['c_rows'], cols=Q['c_cols'], side_curve=rnd.uniform(-0.04, 0.04))
    mir = rnd.random() < 0.5
    rot, org = B.frame(p + nrm * 0.05, d, nrm, mirror=mir)
    if mir:  # le miroir inverse l'orientation des faces : on la rétablit (normale vers l'extérieur)
        faces = [tuple(reversed(fc)) for fc in faces]
    tip = pa + np.array(d) * L * 0.7
    col = M.couleur_zone(tip, np.array(nrm)) * rnd.uniform(0.95, 1.05)
    # Normale : celle du corps, légèrement inclinée vers la pointe de la plume (relief très doux).
    nn = (nrm * 0.92 + d * 0.08).normalized()
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*np.clip(col, 0, 1), 1), group=poids_corps(pa), normal=nn)
lap('plumes construites')
plumage = mb.build('Plumes de contour', mat_plume, c_plumes)
plumage.visible_shadow = False  # pas d'ombres portées entre les couches de plumes (aspect « écailles »)
B.skin(plumage, arm)
print('plumes de contour :', len(points))

# ---------------------------------------------------------------------------------------------
lap('plumage objet')
# Ailes : rémiges, couvertures, alule, sous-alaires, scapulaires — avec position « repliée » (morph)

UP = V((0, 0.0, 1))
FOLD_UP = V((1, 0, 0.75)).normalized()          # normale du flanc (aile repliée)
FOLD_DIR = V((-0.13, -1, -0.1)).normalized()    # plumes repliées : vers l'arrière, pointes convergeant au-dessus du croupion
S_, E_, W_ = V((1.05, 0.95, 0.78)), V((1.38, -0.7, 0.5)), V((1.52, 0.95, 0.6))  # épaule, coude, poignet repliés
Mf_, Df_ = V((1.6, -0.45, 0.66)), V((1.62, -1.1, 0.68))


def lerp(a, b, t):
    return a + (b - a) * t


def along(bone, t, folded=False):
    """Point au paramètre t sur un os, au repos ou replié."""
    if not folded:
        seg = {'humerus': (H0, H1), 'avantbras': (H1, U1), 'main': (U1, M1), 'doigt': (M1, D1)}[bone]
    else:
        seg = {'humerus': (S_, E_), 'avantbras': (E_, W_), 'main': (W_, Mf_), 'doigt': (Mf_, Df_)}[bone]
    return lerp(seg[0], seg[1], t)


def dir_angle(deg, z=0.0):
    a = math.radians(deg)  # 0° = vers l'arrière (-Y), 90° = vers l'extérieur (+X)
    return V((math.sin(a), -math.cos(a), z)).normalized()


feathers = []  # dicts : style, bone, t, angle, L, W, layer, fold_order, fwd (décalage vers le bord d'attaque), etc.

# Primaires P1…P10 (P10 = la plus externe, vestigiale)
P_LEN = [4.25, 4.45, 4.65, 4.9, 5.15, 5.35, 5.4, 5.3, 4.8, 1.9]
P_W = [1.25, 1.25, 1.22, 1.18, 1.14, 1.1, 1.04, 0.98, 0.9, 0.5]  # assez larges pour se chevaucher
for i in range(10):
    if i < 6:
        bone, t = 'main', 0.08 + i * (0.92 / 5)
    else:
        bone, t = 'doigt', 0.2 + (i - 6) * 0.26
    ang = 20 + 38 * (i / 9) ** 1.2
    feathers.append(dict(style='primaire' if i < 6 else 'primaire_ext', bone=bone, t=t, ang=ang, L=P_LEN[i], W=P_W[i],
                         z=-0.012 * i, bend=0.07, fold=0.06, twist=-0.12 - 0.02 * i, rachis=0.024,
                         fz=0.0 + 0.012 * (9 - i), fspread=-2 + i * 0.5, kind='P', i=i))
# Secondaires S1…S6 et tertiaires S7…S9
S_LEN = [4.0, 3.95, 3.9, 3.85, 3.8, 3.75, 3.55, 3.3, 3.0]
for i in range(9):
    if i < 6:
        bone, t, ang, style = 'avantbras', 0.96 - i * 0.135, 12 - i * 2, 'secondaire'
    elif i < 8:
        bone, t, ang, style = 'avantbras', 0.18 - (i - 6) * 0.1, -4 - (i - 6) * 4, 'tertiaire'
    else:
        bone, t, ang, style = 'humerus', 0.9, -12, 'tertiaire'
    feathers.append(dict(style=style, bone=bone, t=t, ang=ang, L=S_LEN[i], W=1.25 if i < 6 else 1.25, z=0.012 * (i + 1),
                         bend=0.06, fold=0.07, twist=0.0, rachis=0.022, fz=0.13 + 0.012 * i + (0.1 if i >= 6 else 0),
                         fspread=-1.5 + i * 0.4, kind='S', i=i))
# Grandes couvertures (pointes blanches → barre alaire) sur les secondaires, couvertures primaires sur les primaires
for f in list(feathers):
    if f['kind'] == 'S' and f['i'] < 8:
        feathers.append(dict(style='grande_couverture', bone=f['bone'], t=f['t'], ang=f['ang'] + 2, L=f['L'] * 0.47, W=0.85,
                             z=0.09 + f['z'], fwd=0.32, bend=0.1, fold=0.1, twist=0, rachis=0.025, fz=0.33 + 0.01 * f['i'],
                             fspread=f['fspread'], kind='GC', i=f['i']))
    if f['kind'] == 'P' and f['i'] < 9:
        feathers.append(dict(style='couverture_primaire', bone=f['bone'], t=f['t'], ang=f['ang'] - 2, L=f['L'] * 0.36, W=0.7,
                             z=0.08 + f['z'], fwd=0.25, bend=0.1, fold=0.1, twist=-0.1, rachis=0.022, fz=0.3 + 0.01 * (9 - f['i']),
                             fspread=f['fspread'], kind='PC', i=f['i']))
# Moyennes couvertures (deux rangées serrées)
for k in range(14):
    t = k / 13
    bone, tt = ('avantbras', 0.12 + t * 0.85) if k < 11 else ('main', (k - 11) * 0.3)
    feathers.append(dict(style='moyenne_couverture', bone=bone, t=tt, ang=8 + 10 * t, L=1.15, W=0.75, z=0.16, fwd=0.62,
                         bend=0.14, fold=0.12, twist=0, rachis=0.0, fz=0.4, fspread=0, kind='MC', i=k))
# Petites couvertures : plusieurs rangées le long du bord d'attaque (bras, avant-bras, main)
for row in range(3):
    for bone, n in (('humerus', 6), ('avantbras', 10), ('main', 5)):
        for k in range(n):
            t = (k + 0.5 * (row % 2)) / n
            feathers.append(dict(style='contour', bone=bone, t=t, ang=14 + rnd.uniform(-6, 6), L=0.62 - 0.08 * row, W=0.5,
                                 z=0.2 + 0.02 * row, fwd=0.82 + 0.17 * row, bend=0.18, fold=0.12, twist=0, rachis=0.0,
                                 fz=0.44 + 0.01 * row, fspread=0, kind='LC', i=k, tint=M.BLEU))
# Alule (« pouce ») : trois plumes au poignet, vers l'avant-extérieur
for k, L in enumerate((1.45, 1.25, 1.0)):
    feathers.append(dict(style='alule', bone='main', t=0.04 + 0.05 * k, ang=96 - 8 * k, L=L, W=0.42, z=0.22 - 0.02 * k, fwd=0.85,
                         bend=0.05, fold=0.05, twist=0, rachis=0.02, fz=0.46, fspread=0, kind='AL', i=k))
# Sous-alaires (dessous de l'aile, gris blanchâtre)
for row in range(2):
    for bone, n in (('humerus', 4), ('avantbras', 9), ('main', 5)):
        for k in range(n):
            t = (k + 0.5) / n
            feathers.append(dict(style='sous_alaire', bone=bone, t=t, ang=6 + rnd.uniform(-4, 4), L=1.7 - 0.4 * row, W=0.8,
                                 z=-0.07 - 0.03 * row, fwd=0.35 + 0.3 * row, bend=-0.05, fold=-0.06, twist=0, rachis=0.0,
                                 fz=-0.06, fspread=0, kind='UC', i=k, up=-1))
# Scapulaires (sur l'épaule, vert du dos) : elles recouvrent la base des tertiaires
for k in range(7):
    t = 0.05 + k * 0.1
    feathers.append(dict(style='contour', bone='humerus', t=t, ang=-18 + 3 * k, L=2.0 - 0.06 * k, W=1.2, z=0.3 + 0.015 * k, fwd=-0.05,
                         bend=0.12, fold=0.1, twist=0, rachis=0.0, fz=0.5, fspread=-6, kind='SC', i=k,
                         tint=M.VERT * 0.95 + M.BLEU_GRIS * 0.05))

TINTS = {'contour': None}


def wing_feather(f, side_mirror):
    """Géométrie d'une plume d'aile (côté droit) au repos et repliée."""
    bone = f['bone']
    base = along(bone, f['t'])
    seg = {'humerus': (H0, H1), 'avantbras': (H1, U1), 'main': (U1, M1), 'doigt': (M1, D1)}[bone]
    bone_dir = (seg[1] - seg[0]).normalized()
    # Bord d'attaque : perpendiculaire à l'os dans le plan de l'aile, vers l'avant.
    lead = UP.cross(bone_dir).normalized()
    if lead.y < 0:
        lead = -lead
    base = base + lead * f.get('fwd', 0.0) + V((0, 0, f['z']))
    d = dir_angle(f['ang'], -0.06)
    up = UP * f.get('up', 1)
    style = f['style']
    st = STYLES[style]
    w_mesh = f['W'] * 2 / (st.inner + st.outer)  # largeur visible réelle (le reste de la tuile est transparent)
    rows = Q['w_rows'] if f['L'] > 2 else Q['w_rows_s']
    rach = f['rachis'] if Q['rachis'] else 0.0
    verts, faces, uvs = B.feather_geometry(f['L'], w_mesh, UV[style], bend=f['bend'], fold=f['fold'], twist=f['twist'],
                                           rows=rows, rachis_r=rach, cols=(-1, 0, 1) if LOD == 'mobile' else (-1, -0.5, 0, 0.5, 1))
    # Version repliée : la plume épouse le flanc (plus courbée, vexille plus creusé).
    fverts, _, _ = B.feather_geometry(f['L'], w_mesh, UV[style], bend=f['bend'] + 0.08, fold=f['fold'] + 0.05,
                                      twist=f['twist'] * 0.3, rows=rows, rachis_r=rach, cols=(-1, 0, 1) if LOD == 'mobile' else (-1, -0.5, 0, 0.5, 1),
                                      side_curve=-0.05)
    rot, org = B.frame(base, d, up, mirror=True)
    rest = B.place(verts, rot, org)
    # Repliée : base sur l'os replié, plume dirigée vers l'arrière le long du flanc, empilée vers l'extérieur.
    fbase = along(bone, f['t'], folded=True)
    fbase = fbase + FOLD_UP * f['fz'] + V((0, 0, 0.02 * f.get('fwd', 0)))
    fd = FOLD_DIR.copy()
    fd.rotate(Matrix.Rotation(math.radians(f['fspread']), 3, FOLD_UP))
    fup = FOLD_UP * f.get('up', 1)
    frot, forg = B.frame(fbase, fd, fup, mirror=True)
    folded = B.place(fverts, frot, forg)
    return rest, folded, faces, uvs


def mirror(pts):
    return [(-x, y, z) for (x, y, z) in pts]


wing_objs = []
for side, sx in (('R', 1), ('L', -1)):
    mb = B.MeshBuilder()
    for f in feathers:
        rest, folded, faces, uvs = wing_feather(f, side)
        if sx < 0:
            rest, folded = mirror(rest), mirror(folded)
            faces = [tuple(reversed(fc)) for fc in faces]
            uvs_corner = uvs
        tint = f.get('tint')
        col = (*tint, 1) if tint is not None else (1, 1, 1, 1)
        if f['style'].startswith('contour') and tint is None:
            col = (*M.BLEU, 1)
        group = f"{ {'humerus': 'humerus', 'avantbras': 'avantbras', 'main': 'main', 'doigt': 'doigt'}[f['bone']] }.{side}"
        if f['kind'] == 'SC':
            group = {f'humerus.{side}': 0.5, 'corps': 0.5}
        mb.add(rest, faces, uvs, col=col, group=group, morph=folded)
    obj = mb.build(f'Aile {"droite" if side == "R" else "gauche"}', mat_plume, c_ailes)
    B.skin(obj, arm)
    wing_objs.append(obj)
print('plumes par aile :', len(feathers))

# Membrane alaire (patagium) sous les couvertures, du corps au poignet
for side, sx in (('R', 1), ('L', -1)):
    mb = B.MeshBuilder()
    chain = [('humerus', H0, H1), ('avantbras', H1, U1), ('main', U1, M1)]
    vs, fs, us, gs, fvs = [], [], [], [], []
    for bone, a, b in chain:
        n = 5
        for k in range(n + 1):
            t = k / n
            p = lerp(a, b, t)
            bd = (b - a).normalized()
            lead = UP.cross(bd).normalized()
            if lead.y < 0:
                lead = -lead
            row = [p + lead * 0.22 + V((0, 0, 0.12)), p + V((0, 0, 0.16)), p - lead * 0.6 + V((0, 0, 0.1))]
            base = len(vs)
            fp = along(bone, t, folded=True)
            frow = [fp + FOLD_UP * 0.02, fp, fp - FOLD_UP * 0.08]  # repliée : plaquée contre le flanc, sous les plumes
            for q, fq in zip(row, frow):
                vs.append(tuple(V((q.x * sx, q.y, q.z))))
                fvs.append(tuple(V((fq.x * sx, fq.y, fq.z))))
                us.append((0.5, 0.5))
                gs.append(f'{bone}.{side}')
            if k < n:
                for c in range(2):
                    a0 = base + c
                    fc = (a0, a0 + 1, a0 + 4, a0 + 3)
                    fs.append(fc if sx > 0 else tuple(reversed(fc)))
    mbm = B.MeshBuilder()
    mbm.verts, mbm.faces, mbm.groups, mbm.morph = vs, fs, gs, fvs
    mbm.uvs = [(0.5, 0.5)] * (len(fs) * 4)
    mbm.cols = [(*M.BLEU_FONCE, 1)] * len(vs)
    pat = mbm.build(f'Membrane alaire {side}', mat_peau, c_ailes)
    B.skin(pat, arm)

# ---------------------------------------------------------------------------------------------
lap('ailes')
# Queue : 12 rectrices en éventail (légère encoche), sus- et sous-caudales
mb = B.MeshBuilder()
PYG = V((0, -3.2, 0.38))
for k in range(12):
    u = (k + 0.5) / 12 * 2 - 1  # -1 … 1
    ax = abs(u)
    L = 4.75 + 0.28 * ax ** 1.5
    ang = u * 13
    d = V((math.sin(math.radians(ang)), -math.cos(math.radians(ang)), -0.06)).normalized()
    base = PYG + V((u * 0.48, 0.15 * ax, -0.02 * ax - 0.012 * (6 - abs(k - 5.5))))
    style = 'rectrice_ext' if k in (0, 11) else 'rectrice'
    verts, faces, uvs = B.feather_geometry(L, 0.95, UV[style], bend=0.05, fold=0.06, twist=0.08 * u, rows=Q['w_rows'], rachis_r=0.022 if Q['rachis'] else 0.0)
    rot, org = B.frame(base, d, V((0, 0, 1)), mirror=(u > 0))
    mb.add(B.place(verts, rot, org), faces, uvs, group='queue')
for k in range(8):  # sus-caudales : vert-bleu, sur la base de la queue
    u = (k + 0.5) / 8 * 2 - 1
    d = V((u * 0.25, -1, -0.12)).normalized()
    verts, faces, uvs = B.feather_geometry(2.1 - 0.3 * abs(u), 0.9, UV['contour'], bend=0.12, fold=0.12, rows=Q['w_rows_s'])
    rot, org = B.frame(V((u * 0.42, -2.75, 0.62)), d, V((0, 0.15, 1)), mirror=u > 0)
    col = M.VERT_JAUNE * 0.5 + M.BLEU_GRIS * 0.5
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*col, 1), group={'queue': 0.6, 'corps': 0.4})
for k in range(7):  # sous-caudales blanches
    u = (k + 0.5) / 7 * 2 - 1
    d = V((u * 0.3, -1, 0.05)).normalized()
    verts, faces, uvs = B.feather_geometry(1.9, 0.95, UV['contour'], bend=-0.08, fold=-0.1, rows=Q['w_rows_s'])
    rot, org = B.frame(V((u * 0.42, -2.7, -0.1)), d, V((0, 0.1, -1)), mirror=u < 0)
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*M.BLANC, 1), group={'queue': 0.5, 'corps': 0.5})
queue = mb.build('Queue', mat_plume, c_queue)
B.skin(queue, arm)

# ---------------------------------------------------------------------------------------------
# Bec : mandibules supérieure et inférieure (loft), narines, soies rictales


def loft_tube(sections, sides=16, close_tip=True):
    """sections : liste (centre Vector, demi-largeur, demi-hauteur, demi_haut?) → sommets/faces."""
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
    if close_tip:
        tip = len(vs)
        vs.append(tuple(sections[-1][0] + V((0, 0.02, 0))))
        last = (n - 1) * sides
        for k in range(sides):
            fs.append((last + k, last + (k + 1) % sides, tip))
    return vs, fs


secs_up, secs_lo = [], []
for i in range(11):
    t = i / 10
    y = 3.38 + t * 0.85
    secs_up.append((V((0, y, 0.98 - 0.16 * t ** 2 + 0.04 * (1 - t))), 0.33 * (1 - t) ** 0.85 + 0.01, 0.2 * (1 - t) ** 0.8 + 0.01, 'top'))
    t2 = t * 0.9
    secs_lo.append((V((0, 3.38 + t2 * 0.85, 0.93 - 0.1 * t2 ** 2)), 0.3 * (1 - t2) ** 0.9 + 0.01, 0.17 * (1 - t2) ** 0.9 + 0.01, 'bottom'))
for name, secs in (('Bec supérieur', secs_up), ('Bec inférieur', secs_lo)):
    vs, fs = loft_tube(secs)
    mbk = B.MeshBuilder()
    mbk.verts, mbk.faces = vs, fs
    mbk.uvs = [(0.5, 0.5)] * (len(fs) * 4)
    mbk.cols = [(1, 1, 1, 1)] * len(vs)
    mbk.groups = ['tete'] * len(vs)
    o = mbk.build(name, mat_bec, c_tete)
    B.skin(o, arm)
# Narines : petites fentes sombres sur le haut du bec
for sx in (1, -1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.045, segments=12, ring_count=6, location=(0.13 * sx, 3.5, 1.09))
    o = bpy.context.active_object
    o.scale = (0.6, 1.6, 0.5)
    o.name = 'Narine'
    o.data.materials.append(mat_paupiere)
    for c in o.users_collection:
        c.objects.unlink(o)
    c_tete.objects.link(o)
    mw = o.matrix_world.copy()
    o.parent, o.parent_type, o.parent_bone = arm, 'BONE', 'tete'
    o.matrix_world = mw

# ---------------------------------------------------------------------------------------------
# Yeux : globe (iris + pupille, reflet de cornée), paupière (anneau)
for sx in (1, -1):
    c = V(M.OEIL) * 1
    c.x *= sx
    axis = V((sx * 0.92, 0.38, 0.05)).normalized()
    bpy.ops.mesh.primitive_uv_sphere_add(radius=M.R_OEIL, segments=Q['eye'][0], ring_count=Q['eye'][1], location=c)
    o = bpy.context.active_object
    o.name = 'Œil'
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    # UV planaire le long de l'axe de l'œil (l'iris regarde vers l'extérieur).
    me = o.data
    uvl = me.uv_layers.active
    for poly in me.polygons:
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (0.5 + p.x / (2.05 * M.R_OEIL), 0.5 + p.y / (2.05 * M.R_OEIL))
    me.materials.append(mat_oeil)
    bpy.ops.object.shade_smooth()
    for cc in o.users_collection:
        cc.objects.unlink(o)
    c_tete.objects.link(o)
    bpy.ops.mesh.primitive_torus_add(major_radius=M.R_OEIL * 0.98, minor_radius=0.04, major_segments=Q['eye'][0], minor_segments=6, location=c + axis * 0.09)
    t = bpy.context.active_object
    t.name = 'Paupière'
    t.rotation_mode = 'QUATERNION'
    t.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    t.data.materials.append(mat_paupiere)
    bpy.ops.object.shade_smooth()
    for cc in t.users_collection:
        cc.objects.unlink(t)
    c_tete.objects.link(t)
    for ob in (o, t):
        mw = ob.matrix_world.copy()
        ob.parent, ob.parent_type, ob.parent_bone = arm, 'BONE', 'tete'
        ob.matrix_world = mw

# ---------------------------------------------------------------------------------------------
# Pattes : tarse écailleux, doigts articulés (3 avant + hallux), griffes recourbées


def tube_along(points, radii, sides=10, scutes=0.0):
    vs, fs = [], []
    n = len(points)
    for i, (p, r) in enumerate(zip(points, radii)):
        d = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a).normalized()
        for k in range(sides):
            th = 2 * math.pi * k / sides
            rr = r * (1 + scutes * (0.5 + 0.5 * math.cos(i * math.pi)))  # bourrelets des écailles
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
    ankle = V((0.6 * sx, 0.15, -1.55))
    foot = V((0.62 * sx, 0.3, -3.0))
    mbp = B.MeshBuilder()
    mbg = B.MeshBuilder()
    pts = [lerp(ankle, foot, i / 14) for i in range(15)]
    rad = [0.12 - 0.025 * i / 14 for i in range(15)]
    vs, fs = tube_along(pts, rad, sides=Q['leg_sides'] + 2, scutes=0.06)
    mbp.add(vs, fs, [(0.5, 0.5)] * 4 * 0 or [(0.5, 0.5)] * len(vs), group=f'tarse.{side}')
    # Doigts : (direction, longueur) ; 3 vers l'avant, hallux vers l'arrière
    toes = [((0.35 * sx, 1, -0.05), 1.05), ((0.0, 1, -0.05), 1.3), ((-0.38 * sx, 1, -0.05), 1.0), ((0.05 * sx, -1, -0.03), 0.95)]
    for (dx, L) in toes:
        d = V(dx).normalized()
        pts = []
        for i in range(13):
            t = i / 12
            pts.append(foot + d * L * t + V((0, 0, -0.08 * math.sin(t * math.pi) * 0.5)))
        rad = [0.075 * (1 - 0.35 * (i / 12)) * (1 + 0.18 * (math.cos(i / 12 * math.pi * 6) > 0.6)) for i in range(13)]
        vs, fs = tube_along(pts, rad, sides=Q['leg_sides'])
        mbp.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'pied.{side}')
        # Griffe : cône courbé vers le bas
        cpts, crad = [], []
        base = pts[-1]
        for i in range(9):
            t = i / 8
            cpts.append(base + d * 0.38 * t + V((0, 0, -0.22 * t * t)))
            crad.append(0.05 * (1 - t) + 0.004)
        vs, fs = tube_along(cpts, crad, sides=Q['leg_sides'])
        mbg.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'pied.{side}')
    for mbx, name, mat in ((mbp, f'Patte {side}', mat_patte), (mbg, f'Griffes {side}', mat_griffe)):
        # UV par coin (non utilisées) : on remet un nombre correct.
        mbx.uvs = [(0.5, 0.5)] * sum(len(f) for f in mbx.faces)
        o = mbx.build(name, mat, c_pattes)
        B.skin(o, arm)

# ---------------------------------------------------------------------------------------------
lap('fin')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f'mesange_{LOD}.blend'))
print(f'OK : out/mesange_{LOD}.blend')
