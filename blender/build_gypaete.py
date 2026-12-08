"""Gypaète barbu (adulte) : construction complète dans Blender, même méthode que la mésange et le colibri.

Usage : LOD=pc|mobile python build_gypaete.py   (crée out/gypaete_{LOD}.blend)

Anatomie prise en compte :
  - très longues ailes étroites : bras et avant-bras longs (16 secondaires + 3 tertiaires), main longue,
    10 primaires dont les 5 externes échancrées (« doigts » qui s'écartent en vol plané) ;
  - longue queue en losange de 12 rectrices, sus- et sous-caudales ;
  - corps fuselé, cou épais couvert de plumes lancéolées rousses ;
  - tête emplumée crème, bandeau noir du bec à l'œil, barbe de soies noires sous le bec ;
  - bec gris corne, crochu ; œil jaune pâle à anneau rouge (sclérotique) ;
  - « culottes » emplumées rousses jusqu'aux doigts, doigts gris, serres sombres.
Unités : décimètres.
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
import gypaete as M  # noqa: E402
import textures as T  # noqa: E402

V = Vector
OUT = os.path.join(os.path.dirname(__file__), 'out')
LOD = os.environ.get('LOD', 'pc')
Q = {
    'pc': dict(rings=32, sections=54, subdiv=1, spacing=0.24, c_rows=3, c_cols=(-1, 0, 1), w_rows=8, w_rows_s=4,
               rachis=True, tile=(256, 512), eye=(24, 12), leg_sides=7, size=1.0, density=0.002),
    'mobile': dict(rings=20, sections=30, subdiv=1, spacing=0.38, c_rows=2, c_cols=(-1, 0, 1), w_rows=4, w_rows_s=2,
                   rachis=False, tile=(128, 256), eye=(14, 8), leg_sides=5, size=1.35, density=0.004),
}[LOD]
K = 1.3  # échelle des petits décalages de l'aile par rapport à la mésange (aile bien plus large)
os.makedirs(OUT, exist_ok=True)
rnd = random.Random(23)
_T0 = _t.time()


def lap(msg):
    print(f'[{_t.time() - _T0:6.1f}s] {msg}', flush=True)


B.clean_scene()
root = B.new_collection(M.NOM)
c_corps = B.new_collection('Corps', root)
c_plumes = B.new_collection('Plumage', root)
c_ailes = B.new_collection('Ailes', root)
c_queue = B.new_collection('Queue', root)
c_tete = B.new_collection('Tête (bec, yeux, barbe)', root)
c_pattes = B.new_collection('Pattes', root)

# ---------------------------------------------------------------------------------------------
# Textures et matériaux
T.TILE_W, T.TILE_H = Q['tile']
UV = T.build_atlas(M.styles(), os.path.join(OUT, f'gypaete_plumes_{LOD}'))
STYLES = {st.name: st for st in M.styles()}
T.iris_texture(os.path.join(OUT, 'gypaete_iris.png'), iris='#e9dc9a', pupil=0.3)
_tex = [os.path.join(OUT, f'gypaete_plumes_{LOD}_{k}.png') for k in ('couleur', 'normales', 'rugosite')]
mat_plume = B.mat_plumes('Plumes', *_tex)
mat_peau = B.mat_simple('Peau / sous-plumage', (1, 1, 1), rough=0.85, vertex=True)
mat_bec = B.mat_simple('Bec', tuple(B.to_linear(M.GRIS_BEC)), rough=0.38, coat=0.25)
mat_bec_pointe = B.mat_simple('Bec (pointe)', tuple(B.to_linear(M.GRIS_BEC * 0.55)), rough=0.3, coat=0.3)
mat_patte = B.mat_simple('Pattes', tuple(B.to_linear(M.GRIS_PATTE)), rough=0.6, coat=0.1)
mat_griffe = B.mat_simple('Griffes', (0.02, 0.018, 0.016), rough=0.25, coat=0.5)
mat_oeil = B.mat_oeil('Œil', os.path.join(OUT, 'gypaete_iris.png'))
mat_anneau = B.mat_simple('Anneau rouge (sclérotique)', tuple(B.to_linear(np.array([0.86, 0.1, 0.09]))), rough=0.35, coat=0.3)
mat_barbe = B.mat_simple('Barbe', (0.012, 0.011, 0.011), rough=0.6)
lap('textures')

# ---------------------------------------------------------------------------------------------
# Squelette (repos : ailes déployées en plané, pattes posées)
H0, H1 = V((1.0, 0.9, 0.6)), V((3.2, 0.3, 0.72))
U1 = V((6.6, 0.95, 0.82))
M1 = V((8.6, 0.8, 0.84))
D1 = V((9.7, 0.62, 0.84))
ANKLE, FOOT = V((0.62, 0.15, -1.5)), V((0.64, 0.35, -2.25))
bones = [
    ('racine', (0, -0.5, 0), (0, 0.5, 0), None),
    ('corps', (0, -2.6, 0.1), (0, 1.6, 0.3), 'racine'),
    ('tete', (0, 1.7, 0.4), (0, 3.6, 0.85), 'corps'),
    ('queue', (0, -2.9, 0.25), (0, -4.5, 0.2), 'corps'),
]
for side, sx in (('R', 1), ('L', -1)):
    f = lambda p: (p.x * sx, p.y, p.z)  # noqa: E731
    bones += [
        (f'humerus.{side}', f(H0), f(H1), 'corps'),
        (f'avantbras.{side}', f(H1), f(U1), f'humerus.{side}'),
        (f'main.{side}', f(U1), f(M1), f'avantbras.{side}'),
        (f'doigt.{side}', f(M1), f(D1), f'main.{side}'),
        (f'cuisse.{side}', (0.55 * sx, -0.3, -0.55), f(ANKLE), 'corps'),
        (f'tarse.{side}', f(ANKLE), f(FOOT), f'cuisse.{side}'),
        (f'pied.{side}', f(FOOT), (0.64 * sx, 1.1, -2.3), f'tarse.{side}'),
    ]
arm = B.armature(bones, root)
lap('squelette')

# ---------------------------------------------------------------------------------------------
# Corps
corps = B.body_mesh(M.PROFIL, rings=Q['rings'], sections=Q['sections'], subdiv=Q['subdiv'], couleur=M.couleur_zone,
                    coll=c_corps, material=mat_peau, relief=0.05)


def poids_corps(p):
    y = p[1]
    if y > 1.6:
        w = min(1, (y - 1.6) / 0.8)  # cou souple : la tête entraîne le haut du cou
        return {'tete': w, 'corps': 1 - w}
    if y < -2.6:
        w = min(1, (-2.6 - y) / 0.4)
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
# Plumes de contour : tête crème, cou roux (lancéolées), dos ardoise strié de blanc, dessous roux


def exclure(p):
    pe = np.array(p)
    for sx in (1, -1):
        if np.linalg.norm(pe - M.OEIL * np.array([sx, 1, 1])) < 0.24:
            return True
    if pe[1] > 3.3 and abs(pe[0]) < 0.3 and 0.55 < pe[2] < 1.05:
        return True  # base du bec
    return False


points = B.sample_surface(corps, lambda p, n: M.taille_contour(p, n) * Q['spacing'] * Q['size'], seed=5, exclude=exclure,
                          density=Q['density'])
lap('echantillonnage')
mb = B.MeshBuilder()
for p, nrm in points:
    p, nrm = V(p), V(nrm)
    pa, na = np.array(p), np.array(nrm)
    L = M.taille_contour(pa, na) * rnd.uniform(0.8, 1.25) * Q['size']
    style = M.style_zone(pa, na)
    flow = V((0, -1, 0)) + V((0, 0, -1)) * 0.35 * min(1, abs(nrm.x))
    flow = (flow - nrm * flow.dot(nrm)).normalized()
    flow.rotate(Matrix.Rotation(math.radians(rnd.uniform(-12, 12)), 3, nrm))
    lift = -math.radians(rnd.uniform(1, 4))
    if style == 'lancéolée':
        lift = math.radians(rnd.uniform(2, 7))  # cou « ébouriffé »
    d = (flow * math.cos(lift) + nrm * math.sin(lift)).normalized()
    W = L * {'lancéolée': 0.5, 'dos': 0.8, 'contour': 0.78}[style]
    verts, faces, uvs = B.feather_geometry(L, W, UV[style], bend=-0.2, fold=-0.04, twist=rnd.uniform(-0.12, 0.12),
                                           rows=Q['c_rows'], cols=Q['c_cols'], side_curve=rnd.uniform(-0.05, 0.05))
    mir = rnd.random() < 0.5
    rot, org = B.frame(p + nrm * 0.05, d, nrm, mirror=mir)
    if mir:
        faces = [tuple(reversed(fc)) for fc in faces]
    tip = pa + np.array(d) * L * 0.7
    col = M.couleur_zone(tip, na, dos=(style == 'dos')) * rnd.uniform(0.94, 1.06)
    nn = (nrm * 0.92 + d * 0.08).normalized()
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*np.clip(col, 0, 1), 1), group=poids_corps(pa), normal=nn)
o = mb.build('Plumes de contour', mat_plume, c_plumes)
o.visible_shadow = False
B.skin(o, arm)
print('plumes de contour :', len(points))
lap('plumage')

# ---------------------------------------------------------------------------------------------
# Ailes, avec position « repliée » (clé de forme aile_repliee)
UP = V((0, 0, 1))
FOLD_UP = V((1, 0, 0.7)).normalized()
FOLD_DIR = V((-0.09, -1, -0.03)).normalized()  # repliées le long du corps, pointes au-dessus de la queue
S_, E_, W_ = V((1.0, 0.9, 0.6)), V((1.22, -1.3, 0.42)), V((1.34, 1.05, 0.52))
Mf_, Df_ = V((1.4, -0.85, 0.62)), V((1.4, -1.75, 0.66))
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


feathers = []
# Primaires P1…P10 : P8-P9 les plus longues ; P6-P10 échancrées (« doigts »), écartées en éventail.
P_LEN = [3.5, 3.7, 3.9, 4.1, 4.35, 4.6, 4.9, 5.15, 5.2, 4.7]
P_W = [0.95, 0.93, 0.9, 0.88, 0.85, 0.8, 0.72, 0.66, 0.62, 0.58]
for i in range(10):
    bone, t = ('main', 0.08 + i * 0.16) if i < 6 else ('doigt', 0.1 + (i - 6) * 0.27)
    ang = 22 + 66 * (i / 9) ** 1.25
    feathers.append(dict(style='primaire' if i < 5 else 'primaire_doigt', bone=bone, t=t, ang=ang, L=P_LEN[i], W=P_W[i],
                         z=-0.012 * K * i, bend=0.04 + 0.02 * (i > 5), fold=0.05, twist=-0.06 - 0.02 * i,
                         rachis=0.024 * K, fz=0.012 * K * (9 - i), fspread=-1.5 + i * 0.3, kind='P', i=i))
# Secondaires S1…S16 et tertiaires
NS_ = 16
for i in range(NS_ + 3):
    if i < NS_:
        bone, t, ang = 'avantbras', 0.97 - i * (0.94 / (NS_ - 1)), 12 - i * 0.9
        L = 3.25 - 0.02 * i
        style, W = 'secondaire', 0.78
    else:
        bone, t, ang = 'humerus', 0.9 - (i - NS_) * 0.25, -6 - (i - NS_) * 7
        L, style, W = 2.8 - 0.3 * (i - NS_), 'tertiaire', 0.9
    feathers.append(dict(style=style, bone=bone, t=t, ang=ang, L=L, W=W, z=0.006 * K * (i + 1),
                         bend=0.04, fold=0.06, twist=0.0, rachis=0.022 * K, fz=(0.13 + 0.008 * i) * K,
                         fspread=-1 + i * 0.18, kind='S', i=i))
# Grandes couvertures et couvertures primaires (striées de blanc)
for f in list(feathers):
    if f['kind'] == 'S':
        feathers.append(dict(style='couverture', bone=f['bone'], t=f['t'], ang=f['ang'] + 2, L=f['L'] * 0.45, W=0.66,
                             z=0.09 * K + f['z'], fwd=0.32 * K, bend=0.1, fold=0.1, twist=0, rachis=0.02 * K,
                             fz=(0.33 + 0.006 * f['i']) * K, fspread=f['fspread'], kind='GC', i=f['i']))
    if f['kind'] == 'P' and f['i'] < 9:
        feathers.append(dict(style='couverture', bone=f['bone'], t=f['t'], ang=f['ang'] - 2, L=f['L'] * 0.3, W=0.55,
                             z=0.08 * K + f['z'], fwd=0.25 * K, bend=0.1, fold=0.1, twist=-0.1, rachis=0.018 * K,
                             fz=(0.3 + 0.01 * (9 - f['i'])) * K, fspread=f['fspread'], kind='PC', i=f['i']))
# Moyennes couvertures
for k in range(20):
    t = k / 19
    bone, tt = ('avantbras', 0.05 + t * 1.1) if k < 16 else ('main', (k - 16) * 0.25)
    feathers.append(dict(style='couverture', bone=bone, t=min(tt, 0.98), ang=8 + 8 * t, L=0.95, W=0.6, z=0.16 * K,
                         fwd=0.62 * K, bend=0.14, fold=0.12, twist=0, rachis=0.0, fz=0.4 * K, fspread=0, kind='MC', i=k))
# Petites couvertures (bord d'attaque)
for row in range(3):
    for bone, n in (('humerus', 6), ('avantbras', 12), ('main', 6)):
        for k in range(n):
            t = (k + 0.5 * (row % 2)) / n
            feathers.append(dict(style='couverture_fine', bone=bone, t=t, ang=14 + rnd.uniform(-6, 6), L=0.55 - 0.08 * row,
                                 W=0.42, z=(0.2 + 0.02 * row) * K, fwd=(0.82 + 0.17 * row) * K, bend=0.18, fold=0.12,
                                 twist=0, rachis=0.0, fz=(0.44 + 0.01 * row) * K, fspread=0, kind='LC', i=k))
# Alule
for k in range(3):
    feathers.append(dict(style='couverture', bone='main', t=0.04 + 0.04 * k, ang=88 - 6 * k, L=0.9 - 0.2 * k, W=0.3,
                         z=(0.2 + 0.01 * k) * K, fwd=0.85 * K, bend=0.05, fold=0.05, twist=0, rachis=0.0,
                         fz=0.46 * K, fspread=0, kind='AL', i=k))
# Sous-alaires (gris plus clair)
for row in range(2):
    for bone, n in (('humerus', 5), ('avantbras', 12), ('main', 6)):
        for k in range(n):
            t = (k + 0.5) / n
            feathers.append(dict(style='sous_alaire', bone=bone, t=t, ang=6 + rnd.uniform(-4, 4), L=1.3 - 0.35 * row, W=0.62,
                                 z=(-0.07 - 0.03 * row) * K, fwd=(0.35 + 0.3 * row) * K, bend=-0.05, fold=-0.06, twist=0,
                                 rachis=0.0, fz=-0.06 * K, fspread=0, kind='UC', i=k, up=-1))
# Scapulaires (ardoise striée, couvrent l'épaule)
for k in range(8):
    feathers.append(dict(style='couverture', bone='humerus', t=0.04 + k * 0.11, ang=-18 + 3 * k, L=1.5 - 0.05 * k, W=0.8,
                         z=(0.3 + 0.012 * k) * K, fwd=-0.05 * K, bend=0.12, fold=0.1, twist=0, rachis=0.0, fz=0.5 * K,
                         fspread=-5, kind='SC', i=k))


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
    mbm.cols = [(*M.ARDOISE, 1)] * len(vs)
    B.skin(mbm.build(f'Membrane alaire {side}', mat_peau, c_ailes), arm)
lap('ailes')

# ---------------------------------------------------------------------------------------------
# Queue en losange : 12 rectrices (les centrales les plus longues), sus- et sous-caudales
mb = B.MeshBuilder()
PYG = V((0, -2.85, 0.25))
for k in range(12):
    u = (k + 0.5) / 12 * 2 - 1
    ax = abs(u)
    L = 4.8 - 1.5 * ax ** 1.2  # queue cunéiforme : rectrices centrales les plus longues
    ang = u * 6
    d = V((math.sin(math.radians(ang)), -math.cos(math.radians(ang)), -0.04)).normalized()
    base = PYG + V((u * 0.42, 0.12 * ax, -0.01 * ax - 0.012 * (6 - abs(k - 5.5))))
    st = STYLES['rectrice']
    verts, faces, uvs = B.feather_geometry(L, 0.78 * 2 / (st.inner + st.outer), UV['rectrice'], bend=0.04, fold=0.06,
                                           twist=0.06 * u, rows=Q['w_rows'], rachis_r=0.03 if Q['rachis'] else 0.0)
    rot, org = B.frame(base, d, V((0, 0, 1)), mirror=(u > 0))
    mb.add(B.place(verts, rot, org), faces, uvs, group='queue')
for k in range(8):  # sus-caudales ardoise
    u = (k + 0.5) / 8 * 2 - 1
    d = V((u * 0.25, -1, -0.12)).normalized()
    verts, faces, uvs = B.feather_geometry(1.7 - 0.25 * abs(u), 0.75, UV['couverture'], bend=0.12, fold=0.12, rows=Q['w_rows_s'])
    rot, org = B.frame(V((u * 0.45, -2.45, 0.55)), d, V((0, 0.15, 1)), mirror=u > 0)
    mb.add(B.place(verts, rot, org), faces, uvs, group={'queue': 0.6, 'corps': 0.4})
for k in range(7):  # sous-caudales rousses
    u = (k + 0.5) / 7 * 2 - 1
    d = V((u * 0.3, -1, 0.05)).normalized()
    verts, faces, uvs = B.feather_geometry(1.6, 0.8, UV['contour'], bend=-0.08, fold=-0.1, rows=Q['w_rows_s'])
    rot, org = B.frame(V((u * 0.45, -2.35, -0.25)), d, V((0, 0.1, -1)), mirror=u < 0)
    mb.add(B.place(verts, rot, org), faces, uvs, col=(*M.ROUX_FONCE, 1), group={'queue': 0.5, 'corps': 0.5})
B.skin(mb.build('Queue', mat_plume, c_queue), arm)
lap('queue')

# ---------------------------------------------------------------------------------------------
# Bec crochu : mandibule supérieure haute qui se recourbe en crochet, mandibule inférieure plus courte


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


y0, y1, zb = M.BEC
NS = 18 if LOD == 'pc' else 10
SIDES = 14 if LOD == 'pc' else 8
secs_up, secs_lo, secs_tip = [], [], []
for i in range(NS + 1):
    t = i / NS
    y = y0 + t * (y1 - y0) * (1 - 0.12 * max(0, t - 0.75) / 0.25)  # le crochet revient un peu vers l'arrière
    hook = max(0.0, (t - 0.72) / 0.28)
    zc = zb + 0.05 * math.sin(t * math.pi * 0.8) - 0.38 * hook ** 1.6  # culmen bombé puis crochet vers le bas
    w = 0.2 * (1 - 0.65 * t) * (1 - 0.7 * hook) + 0.015
    h = 0.17 * (1 - 0.35 * t) * (1 - 0.6 * hook) + 0.02
    (secs_tip if t > 0.78 else secs_up).append((V((0, y, zc + 0.02)), w, h, 'top'))
secs_tip.insert(0, secs_up[-1])
for i in range(NS + 1):
    t = i / NS * 0.8
    y = y0 + t * (y1 - y0)
    secs_lo.append((V((0, y, zb - 0.06 - 0.04 * t)), 0.18 * (1 - 0.7 * t) + 0.015, 0.1 * (1 - 0.6 * t) + 0.012, 'bottom'))
for name, secs, mat in (('Bec supérieur', secs_up, mat_bec), ('Bec (crochet)', secs_tip, mat_bec_pointe), ('Bec inférieur', secs_lo, mat_bec)):
    vs, fs = loft_tube(secs, sides=SIDES)
    mbk = B.MeshBuilder()
    mbk.verts, mbk.faces = vs, fs
    mbk.uvs = [(0.5, 0.5)] * (len(fs) * 4)
    mbk.cols = [(1, 1, 1, 1)] * len(vs)
    mbk.groups = ['tete'] * len(vs)
    B.skin(mbk.build(name, mat, c_tete), arm)

# Barbe : touffe de soies noires sous la base du bec (pendante, vers l'avant), et soies sur les narines
mbb = B.MeshBuilder()


def soie(p0, d, L, r0):
    d = V(d).normalized()
    a = d.orthogonal().normalized()
    b = d.cross(a).normalized()
    pts = []
    seg = 5
    for i in range(seg + 1):
        t = i / seg
        p = V(p0) + d * L * t + V((0, 0, -0.06)) * t * t
        r = r0 * (1 - 0.85 * t)
        for k in range(3):
            th = 2 * math.pi * k / 3
            pts.append(tuple(p + (a * math.cos(th) + b * math.sin(th)) * r))
    fs = []
    for i in range(seg):
        for k in range(3):
            a0, b0 = i * 3 + k, i * 3 + (k + 1) % 3
            fs.append((a0, b0, b0 + 3, a0 + 3))
    mbb.add(pts, fs, [(0.5, 0.5)] * len(pts), group='tete')


n_barbe = 46 if LOD == 'pc' else 18
for k in range(n_barbe):
    x = rnd.uniform(-0.16, 0.16)
    p0 = (x, y0 + 0.05 + rnd.uniform(0, 0.25), zb - 0.12 + rnd.uniform(-0.03, 0.03))
    soie(p0, (x * 0.8, rnd.uniform(0.6, 1.0), -rnd.uniform(0.9, 1.4)), rnd.uniform(0.35, 0.6), 0.016)
for k in range(n_barbe // 3):
    sx = 1 if k % 2 else -1
    p0 = (sx * rnd.uniform(0.08, 0.16), y0 + rnd.uniform(0.0, 0.15), zb + 0.08 + rnd.uniform(0, 0.08))
    soie(p0, (sx * 0.3, 1, 0.1), rnd.uniform(0.2, 0.32), 0.01)
mbb.uvs = [(0.5, 0.5)] * sum(len(fc) for fc in mbb.faces)
B.skin(mbb.build('Barbe', mat_barbe, c_tete), arm)
lap('bec')

# ---------------------------------------------------------------------------------------------
# Yeux : iris jaune pâle, anneau rouge vif (sclérotique), cornée brillante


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
    axis = V((sx * 0.85, 0.5, 0.12)).normalized()
    c = c + axis * 0.03  # œil un peu saillant, au-dessus des plumes de la face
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
    bpy.ops.mesh.primitive_torus_add(major_radius=M.R_OEIL * 0.9, minor_radius=0.03, major_segments=Q['eye'][0],
                                     minor_segments=8, location=c + axis * 0.06)
    t = bpy.context.active_object
    t.name = 'Anneau rouge'
    t.rotation_mode = 'QUATERNION'
    t.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    t.data.materials.append(mat_anneau)
    bpy.ops.object.shade_smooth()
    reparent(o, c_tete)
    reparent(t, c_tete)

# ---------------------------------------------------------------------------------------------
# Pattes : « culotte » emplumée rousse jusqu'aux doigts, doigts gris écailleux, serres sombres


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
    mbp, mbg, mbf = B.MeshBuilder(), B.MeshBuilder(), B.MeshBuilder()
    pts = [lerp(ankle, foot, i / 8) for i in range(9)]
    vs, fs = tube_along(pts, [0.16 - 0.04 * i / 8 for i in range(9)], sides=Q['leg_sides'] + 2)
    mbp.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'tarse.{side}')
    # Plumes de la culotte : couvrent la cuisse et le tarse, pointes vers le bas et l'arrière.
    nring = 7 if LOD == 'pc' else 4
    for j in range(nring):
        t = j / (nring - 1)
        c = lerp(V((0.55 * sx, -0.25, -0.75)), foot + V((0, -0.05, 0.25)), t)
        nk = 9 if LOD == 'pc' else 6
        for k in range(nk):
            th = 2 * math.pi * (k + 0.5 * (j % 2)) / nk
            nrm = V((math.cos(th), math.sin(th) * 0.6, 0)).normalized()
            rad = (0.42 - 0.24 * t)
            base = c + nrm * rad * 0.7
            d = (V((0, -0.35, -1)) + nrm * 0.25).normalized()
            L = 0.75 - 0.3 * t
            verts, faces, uvs = B.feather_geometry(L, L * 0.6, UV['contour'], bend=-0.15, fold=-0.05, rows=Q['c_rows'], cols=Q['c_cols'])
            rot, org = B.frame(base, d, nrm, mirror=(k % 2 == 0))
            if k % 2 == 0:
                faces = [tuple(reversed(fc)) for fc in faces]
            col = M.ROUX * rnd.uniform(0.92, 1.05)
            g = f'tarse.{side}' if t > 0.35 else {f'cuisse.{side}': 0.6, 'corps': 0.4}
            mbf.add(B.place(verts, rot, org), faces, uvs, col=(*col, 1), group=g)
    toes = [((0.35 * sx, 1, -0.05), 0.75), ((0.0, 1, -0.05), 0.9), ((-0.38 * sx, 1, -0.05), 0.72), ((0.05 * sx, -1, -0.03), 0.6)]
    for (dx, L) in toes:
        d = V(dx).normalized()
        pts = [foot + d * L * (i / 8) + V((0, 0, -0.06 * math.sin(i / 8 * math.pi))) for i in range(9)]
        vs, fs = tube_along(pts, [0.075 * (1 - 0.35 * i / 8) for i in range(9)], sides=Q['leg_sides'], scutes=0.08)
        mbp.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'pied.{side}')
        cpts = [pts[-1] + d * 0.32 * (i / 6) + V((0, 0, -0.22 * (i / 6) ** 2)) for i in range(7)]
        vs, fs = tube_along(cpts, [0.05 * (1 - i / 6) + 0.006 for i in range(7)], sides=Q['leg_sides'])
        mbg.add(vs, fs, [(0.5, 0.5)] * len(vs), group=f'pied.{side}')
    for mbx, name, mat in ((mbp, f'Patte {side}', mat_patte), (mbg, f'Serres {side}', mat_griffe)):
        mbx.uvs = [(0.5, 0.5)] * sum(len(fc) for fc in mbx.faces)
        B.skin(mbx.build(name, mat, c_pattes), arm)
    B.skin(mbf.build(f'Culotte {side}', mat_plume, c_pattes), arm)

lap('fin')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f'gypaete_{LOD}.blend'))
print(f'OK : out/gypaete_{LOD}.blend')
