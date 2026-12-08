"""Chat tigré gris (« tabby » maquereau) : modèle 3D pour Envol, construit dans Blender.

Usage : LOD=pc|mobile python build_chat.py   (crée out/chat_{LOD}.blend)

Méthode :
  - corps, pattes et queue : squelette de sommets + modificateur Skin (peau continue) + subdivision ;
  - tête sculptée à part (crâne, museau, joues, menton), oreilles en cornet (intérieur rose), yeux à pupille
    fendue, truffe, moustaches ;
  - pelage tigré peint dans les couleurs de sommets (rayures maquereau, « M » sur le front, anneaux de la queue,
    bracelets aux pattes, ventre et menton clairs). Le canal alpha porte la longueur du poil (0 = pas de poil),
    utilisée par le jeu pour la fourrure en coques (« shell fur ») ;
  - squelette de 25 os (bassin, colonne, poitrine, cou, tête, 4 os de queue, 4 os par patte), poids automatiques.
Unités : mètres (taille réelle : ~46 cm du nez à la base de la queue, queue ~30 cm, 25 cm au garrot).
Repère Blender : X vers la droite du chat, Y vers l'avant, Z vers le haut.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import builder as B  # noqa: E402
from textures import srgb, value_noise  # noqa: E402

V = Vector
OUT = os.path.join(os.path.dirname(__file__), 'out')
LOD = os.environ.get('LOD', 'pc')
Q = {'pc': dict(subdiv=3, head=(64, 40), ear=(8, 6), eye=(24, 12)),
     'mobile': dict(subdiv=2, head=(36, 22), ear=(5, 4), eye=(14, 8))}[LOD]
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------------------------------------
# Couleurs (sRGB)
GRIS = srgb('#7f7c77')
GRIS_CLAIR = srgb('#a8a49c')
CREME = srgb('#d0cabe')
RAYURE = srgb('#34312e')
RAYURE_MOY = srgb('#5a5650')
ROSE_NEZ = srgb('#a8716f')
ROSE_OREILLE = srgb('#b98f8a')
NOIR = srgb('#141210')

rng = np.random.default_rng(3)
_NOISE = value_noise((256, 256), 18, 7)


def bruit(a, b):
    """Bruit doux 2D (0..1) pour casser la régularité des rayures."""
    i = int(a * 40) % 256
    j = int(b * 40) % 256
    return float(_NOISE[i, j])


def _mix(a, b, t):
    t = min(1.0, max(0.0, t))
    return a * (1 - t) + b * t


def smooth(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------------------------------------
# Squelette de la peau (modificateur Skin) : sommets, rayons, arêtes
SPINE = [  # (position, rayon)
    ((0, -0.49, 0.19), 0.009),   # 0 bout de la queue
    ((0, -0.43, 0.18), 0.013),
    ((0, -0.35, 0.185), 0.015),
    ((0, -0.275, 0.20), 0.017),
    ((0, -0.215, 0.212), 0.026),  # 4 base de la queue
    ((0, -0.16, 0.212), 0.066),   # 5 bassin
    ((0, -0.075, 0.222), 0.075),  # 6 reins
    ((0, 0.02, 0.218), 0.08),     # 7 thorax
    ((0, 0.10, 0.205), 0.071),    # 8 poitrail
    ((0, 0.15, 0.232), 0.053),    # 9 base du cou
    ((0, 0.188, 0.262), 0.046),   # 10 cou (sous la tête)
]
FRONT = [((0.045, 0.122, 0.152), 0.03), ((0.046, 0.10, 0.095), 0.021), ((0.042, 0.118, 0.035), 0.0135),
         ((0.042, 0.135, 0.013), 0.0165), ((0.042, 0.152, 0.011), 0.014)]
HIND = [((0.046, -0.135, 0.165), 0.046), ((0.056, -0.098, 0.105), 0.028), ((0.05, -0.185, 0.046), 0.0125),
        ((0.05, -0.168, 0.014), 0.015), ((0.05, -0.145, 0.011), 0.0135)]

HEAD_C = np.array([0.0, 0.228, 0.292])
HEAD_R = np.array([0.05, 0.047, 0.043])
EYE = np.array([0.0252, 0.2605, 0.3025])
R_EYE = 0.0116


def skin_object(name, verts, radii, edges, root=0, flatten=False):
    """Peau continue autour d'une chaîne de sommets (modificateur Skin), puis lissée (subdivision)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, edges, [])
    obj = B.link(bpy.data.objects.new(name, me), c_corps)
    sk = obj.modifiers.new('Peau', 'SKIN')
    sk.branch_smoothing = 0.6
    sk.use_smooth_shade = True
    for i, r in enumerate(radii):
        sv = me.skin_vertices[0].data[i]
        sv.radius = (r, r * 1.08) if flatten else (r, r)  # tronc un peu plus haut que large
        sv.use_root = (i == root)
    sub = obj.modifiers.new('Lissage', 'SUBSURF')
    sub.levels = sub.render_levels = Q['subdiv']
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier='Peau')
    bpy.ops.object.modifier_apply(modifier='Lissage')
    obj.select_set(False)
    return obj


def body_skin():
    """Tronc + queue + cou d'un seul tenant ; chaque patte est une peau à part qui part de l'intérieur du corps
    (pas de « palmure » aux embranchements). Le tout est réuni en un seul objet."""
    parts = [skin_object('Corps', [p for p, _ in SPINE], [r for _, r in SPINE], [(i, i + 1) for i in range(len(SPINE) - 1)], root=6, flatten=True)]
    for chain, inner in ((FRONT, ((0.03, 0.118, 0.19), 0.036)), (HIND, ((0.036, -0.15, 0.2), 0.05))):
        for sx in (1, -1):
            pts = [inner] + chain
            verts = [(p[0] * sx, p[1], p[2]) for p, _ in pts]
            parts.append(skin_object('Patte', verts, [r for _, r in pts], [(i, i + 1) for i in range(len(pts) - 1)]))
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = parts[0]
    obj.select_set(False)
    return obj


def tabby_corps(p, n):
    """Couleur et longueur de poil du corps, des pattes et de la queue."""
    x, y, z = p
    ax = abs(x)
    nz = n[2]
    # Queue : anneaux, bout foncé.
    if y < -0.205:
        t = (-0.205 - y)
        ring = math.sin(t / 0.036 * 2 * math.pi + 0.6)
        col = _mix(GRIS, RAYURE, smooth(0.25, 0.6, ring))
        if y < -0.465:
            col = RAYURE * 1.05
        col = _mix(col, GRIS_CLAIR, smooth(-0.2, -0.7, nz) * 0.5)  # dessous de la queue plus clair
        return col, 0.95
    # Pattes (sous le corps) : bracelets, dessous des pattes clair.
    if z < 0.165 and ax > 0.022:
        front = y > 0
        bars = math.sin(z / 0.026 * 2 * math.pi + (0.8 if front else 2.0))
        col = _mix(GRIS_CLAIR if front else GRIS, RAYURE_MOY, smooth(0.35, 0.75, bars) * smooth(0.02, 0.06, z))
        if z < 0.03:
            col = _mix(col, CREME, 0.5)  # pattes claires
        if not front and y < -0.15 and n[1] < -0.5 and z < 0.09:
            col = RAYURE  # arrière des jarrets foncé
        fur = 0.45 + 0.5 * smooth(0.02, 0.14, z)
        return col, fur
    # Tronc : angle autour de la colonne (0 = dos, π = ventre).
    zc = 0.22
    a = math.atan2(ax, z - zc + 0.01)
    if nz < -0.35 or a > 2.3:
        return _mix(CREME, GRIS_CLAIR, bruit(y * 3, x * 3) * 0.6), 1.1  # ventre
    # Rayures « maquereau » : bandes verticales partant de la ligne du dos, ondulées.
    ph = y / 0.034 + 0.35 * math.sin(a * 2.4 + y * 9) + (bruit(y * 2, a) - 0.5) * 0.9
    s = math.sin(ph * 2 * math.pi)
    dark = smooth(0.3, 0.7, s) * (1 - smooth(1.5, 2.2, a))
    col = _mix(GRIS, RAYURE, dark)
    if a < 0.22:
        col = _mix(col, RAYURE, 0.85)  # ligne dorsale
    if y > 0.13:  # colliers au cou
        col = _mix(GRIS_CLAIR, RAYURE_MOY, smooth(0.3, 0.75, math.sin(y / 0.03 * 2 * math.pi)) * (1 - smooth(1.4, 2.0, a)))
        if a > 1.8:
            col = CREME
    col = _mix(col, GRIS_CLAIR, smooth(1.6, 2.3, a) * 0.6)
    return col, 1.0


def head_mesh():
    """Tête sculptée : ellipsoïde déformé (museau, coussinets des moustaches, joues, front, menton)."""
    nu, nv = Q['head']
    verts, faces = [], []
    dirs = []
    for j in range(nv + 1):
        th = math.pi * j / nv  # 0 = haut
        for i in range(nu):
            ph = 2 * math.pi * i / nu
            d = np.array([math.sin(th) * math.sin(ph), math.sin(th) * math.cos(ph), math.cos(th)])  # Y = avant
            dirs.append(d)
    for d in dirs:
        dx, dy, dz = d
        r = HEAD_R.copy()
        p = d * r
        fwd = max(0.0, dy)
        # Museau : avancé et resserré, plutôt bas.
        muz = fwd ** 4 * math.exp(-((dz + 0.28) / 0.42) ** 2)
        p[1] += 0.019 * muz
        p[0] *= 1 - 0.22 * fwd ** 3
        # Coussinets des moustaches (deux bosses de part et d'autre du nez).
        for sx in (1, -1):
            c = np.array([0.42 * sx, 0.86, -0.3])
            p += d * 0.0045 * math.exp(-np.sum((d - c) ** 2) / 0.05)
        # Front plus plat, joues pleines, menton.
        if dz > 0.3 and dy > 0:
            p[1] -= 0.007 * dz * fwd
        if dy < 0.45 and dz < 0.15:
            p[0] *= 1 + 0.1 * math.exp(-((dz + 0.35) / 0.4) ** 2)
        p[2] -= 0.004 * math.exp(-((dy - 0.75) / 0.3) ** 2 - ((dz + 0.85) / 0.25) ** 2)  # menton
        verts.append(tuple(HEAD_C + p))
    for j in range(nv):
        for i in range(nu):
            a = j * nu + i
            b = j * nu + (i + 1) % nu
            faces.append((a, b, b + nu, a + nu))
    return verts, faces, dirs


def tabby_tete(p, d):
    """Couleur et longueur de poil de la tête (d : direction depuis le centre de la tête)."""
    dx, dy, dz = d
    adx = abs(dx)
    col = GRIS
    # Bas du museau, menton, lèvres : crème ; tour des yeux clair.
    if dz < -0.25 and dy > 0.2:
        col = CREME
    eye = EYE * np.array([np.sign(p[0]) or 1, 1, 1])
    de = np.linalg.norm(p - eye)
    if de < 0.019:
        col = _mix(CREME, col, smooth(0.014, 0.019, de))
    # « M » et lignes du front : bandes sombres qui remontent vers le crâne.
    if dz > 0.25 and dy > -0.55:
        for k in (-2, -1, 0, 1, 2):
            cx = k * 0.2 + 0.05 * math.sin(dz * 6) * np.sign(k)
            w = 0.045 if k == 0 else 0.04
            if abs(dx - cx) < w and not (dy > 0.55 and dz < 0.45 and k == 0):
                col = _mix(col, RAYURE, 0.85)
    # Crâne arrière et nuque : rayures continues avec le dos.
    if dy < -0.55 and dz > -0.2:
        if math.sin(dx * 9) > 0.2:
            col = _mix(col, RAYURE, 0.75)
    # Lignes des joues, depuis le coin externe de l'œil vers l'arrière.
    if adx > 0.55 and dy < 0.55:
        for z0 in (-0.02, -0.28):
            zz = z0 - 0.25 * (0.5 - dy)
            if abs(dz - zz) < 0.055:
                col = _mix(col, RAYURE, 0.85)
    # Ligne de la bouche, sous le nez.
    if dy > 0.75 and -0.55 < dz < -0.38 and adx < 0.35:
        col = _mix(col, RAYURE, 0.5)
    fur = 0.5
    if dy > 0.55 and dz < 0.05:
        fur = 0.3  # museau : poil ras
    if de < 0.0165:
        fur = 0.0  # pas de poil sur les yeux
    if dy > 0.9 and dz > -0.35:
        fur = 0.0  # truffe
    return col, fur


def ear_meshes(sx):
    """Oreille en cornet : face interne rose (duvet clair au bord), face externe tigrée."""
    nu, nv = Q['ear']
    B1 = np.array([0.014 * sx, 0.222, 0.325])  # base avant (côté front)
    B2 = np.array([0.05 * sx, 0.207, 0.307])  # base externe
    T = np.array([0.044 * sx, 0.212, 0.358])   # pointe
    back = np.array([0.0, -1.0, 0.15])
    inner, outer, cin, cout, faces = [], [], [], [], []
    for j in range(nv + 1):
        u = j / nv
        for i in range(nu + 1):
            v = i / nu
            base = B1 + (B2 - B1) * v
            p = base + (T - base) * u + back * 0.011 * (1 - u) * math.sin(math.pi * v)  # creux du cornet
            p = p + np.array([0, 0, 0.004]) * math.sin(math.pi * v) * (1 - u)
            inner.append(tuple(p))
            outer.append(tuple(p + back * 0.0028))
            edge = min(v, 1 - v, 1 - u)
            cin.append((*_mix(ROSE_OREILLE, CREME, smooth(0.25, 0.0, edge) * 0.7), 0.0))
            cout.append((*_mix(GRIS, RAYURE, 0.25 + 0.5 * u), 0.0))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            f = (a, a + 1, a + nu + 2, a + nu + 1)
            faces.append(f if sx < 0 else tuple(reversed(f)))
    return inner, outer, cin, cout, faces


def iris_chat(path, size=256):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    c = size / 2
    x, y = (xx - c) / c, (yy - c) / c
    r = np.hypot(x, y)
    a = np.arctan2(y, x)
    fib = 0.8 + 0.2 * np.sin(a * 70 + value_noise((size, size), 5, 2) * 5)
    inner = srgb('#c9b13a')
    outer = srgb('#8faa45')
    col = (inner[None, None] * (1 - r[..., None]) + outer[None, None] * r[..., None]) * fib[..., None]
    col = np.where((r > 0.88)[..., None], col * 0.35, col)
    pupil = (np.abs(x) < 0.13 * np.sqrt(np.clip(1 - (y / 0.82) ** 2, 0, 1))) & (np.abs(y) < 0.82)
    col = np.where(pupil[..., None], np.array([0.01, 0.01, 0.012]), col)
    col = np.where((r > 0.98)[..., None], np.array([0.02, 0.02, 0.02]), col)
    from PIL import Image
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8), 'RGB').save(path)


# =============================================================================================
B.clean_scene()
root = B.new_collection('Chat tigré gris')
c_corps = B.new_collection('Corps', root)
c_tete = B.new_collection('Tête', root)

mat_fur = B.mat_simple('Fourrure', (1, 1, 1), rough=0.9, vertex=True)
mat_ear = B.mat_simple('Oreilles', (1, 1, 1), rough=0.75, vertex=True)
mat_nose = B.mat_simple('Truffe', tuple(B.to_linear(ROSE_NEZ)), rough=0.45, coat=0.2)
mat_whisk = B.mat_simple('Moustaches', (0.85, 0.84, 0.8), rough=0.4)
iris_chat(os.path.join(OUT, 'chat_iris.png'))
mat_eye = B.mat_oeil('Œil', os.path.join(OUT, 'chat_iris.png'))
mat_lid = B.mat_simple('Paupière', (0.02, 0.02, 0.02), rough=0.5)

# Squelette
BONES = [
    ('racine', (0, -0.1, 0.0), (0, 0.0, 0.0), None),
    ('bassin', (0, -0.215, 0.215), (0, -0.08, 0.228), 'racine'),
    ('colonne', (0, -0.08, 0.228), (0, 0.06, 0.224), 'bassin'),
    ('poitrine', (0, 0.06, 0.224), (0, 0.15, 0.232), 'colonne'),
    ('cou', (0, 0.15, 0.232), (0, 0.2, 0.275), 'poitrine'),
    ('tete', (0, 0.2, 0.275), (0, 0.3, 0.29), 'cou'),
    ('queue.1', (0, -0.215, 0.215), (0, -0.28, 0.20), 'bassin'),
    ('queue.2', (0, -0.28, 0.20), (0, -0.36, 0.185), 'queue.1'),
    ('queue.3', (0, -0.36, 0.185), (0, -0.44, 0.18), 'queue.2'),
    ('queue.4', (0, -0.44, 0.18), (0, -0.505, 0.19), 'queue.3'),
]
for side, sx in (('R', 1), ('L', -1)):
    f = lambda p: (p[0] * sx, p[1], p[2])  # noqa: E731
    BONES += [
        (f'epaule.{side}', f((0.028, 0.12, 0.215)), f(FRONT[0][0]), 'poitrine'),
        (f'bras.{side}', f(FRONT[0][0]), f(FRONT[1][0]), f'epaule.{side}'),
        (f'avantbras.{side}', f(FRONT[1][0]), f(FRONT[2][0]), f'bras.{side}'),
        (f'main.{side}', f(FRONT[2][0]), f((0.042, 0.158, 0.010)), f'avantbras.{side}'),
        (f'cuisse.{side}', f(HIND[0][0]), f(HIND[1][0]), 'bassin'),
        (f'jambe.{side}', f(HIND[1][0]), f(HIND[2][0]), f'cuisse.{side}'),
        (f'tarse.{side}', f(HIND[2][0]), f(HIND[3][0]), f'jambe.{side}'),
        (f'pied.{side}', f(HIND[3][0]), f((0.05, -0.138, 0.009)), f'tarse.{side}'),
    ]
# .R = côté droit du chat (+X), .L = côté gauche ; le jeu lit ces noms.
arm = B.armature(BONES, root)

# Corps
corps = body_skin()
me = corps.data
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
n = len(me.vertices)
co = np.empty(n * 3, np.float32)
no = np.empty(n * 3, np.float32)
me.vertices.foreach_get('co', co)
me.vertices.foreach_get('normal', no)
co, no = co.reshape(-1, 3), no.reshape(-1, 3)
cols = np.ones((n, 4), np.float32)
for i in range(n):
    c, fur = tabby_corps(co[i], no[i])
    c = c * (0.94 + 0.12 * bruit(co[i][1] * 9, co[i][2] * 9))
    cols[i, :3] = B.to_linear(np.clip(c, 0, 1))
    cols[i, 3] = fur
ca.data.foreach_set('color', cols.ravel())
me.materials.append(mat_fur)
print('corps :', n, 'sommets')
# Poids automatiques (chaleur des os).
bpy.ops.object.select_all(action='DESELECT')
corps.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
bpy.ops.object.select_all(action='DESELECT')

# Tête
hv, hf, hd = head_mesh()
mb = B.MeshBuilder()
mb.verts = [tuple(v) for v in hv]
mb.faces = hf
mb.uvs = [(0.5, 0.5)] * (len(hf) * 4)
hc = []
for v, d in zip(hv, hd):
    c, fur = tabby_tete(np.array(v), d)
    c = c * (0.95 + 0.1 * bruit(v[0] * 20 + 3, v[2] * 20))
    hc.append((*np.clip(c, 0, 1), fur))
mb.cols = hc
mb.groups = [{'tete': 1.0}] * len(hv)
tete = mb.build('Tête', mat_fur, c_tete)
B.skin(tete, arm)

# Oreilles
mbe = B.MeshBuilder()
for sx in (1, -1):
    inner, outer, cin, cout, faces = ear_meshes(sx)
    for pts, cs, fs in ((inner, cin, faces), (outer, cout, [tuple(reversed(f)) for f in faces])):
        base = len(mbe.verts)
        mbe.verts += pts
        mbe.faces += [tuple(base + i for i in f) for f in fs]
        mbe.cols += cs
        mbe.groups += ['tete'] * len(pts)
mbe.uvs = [(0.5, 0.5)] * sum(len(f) for f in mbe.faces)
B.skin(mbe.build('Oreilles', mat_ear, c_tete), arm)


def reparent(o):
    for cc in o.users_collection:
        cc.objects.unlink(o)
    c_tete.objects.link(o)
    mw = o.matrix_world.copy()
    o.parent, o.parent_type, o.parent_bone = arm, 'BONE', 'tete'
    o.matrix_world = mw


# Yeux (iris vert-doré, pupille fendue) + fin liseré sombre des paupières
for sx in (1, -1):
    c = V(EYE)
    c.x *= sx
    axis = V((sx * 0.42, 1, 0.1)).normalized()
    bpy.ops.mesh.primitive_uv_sphere_add(radius=R_EYE, segments=Q['eye'][0], ring_count=Q['eye'][1], location=c)
    o = bpy.context.active_object
    o.name = 'Œil'
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    me_e = o.data
    uvl = me_e.uv_layers.active
    for poly in me_e.polygons:
        for li in poly.loop_indices:
            q = me_e.vertices[me_e.loops[li].vertex_index].co
            uvl.data[li].uv = (0.5 + q.x / (2.05 * R_EYE), 0.5 + q.y / (2.05 * R_EYE))
    me_e.materials.append(mat_eye)
    bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=R_EYE * 0.93, minor_radius=0.0016, major_segments=Q['eye'][0],
                                     minor_segments=5, location=c + axis * 0.0042)
    t = bpy.context.active_object
    t.name = 'Paupière'
    t.rotation_mode = 'QUATERNION'
    t.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    t.data.materials.append(mat_lid)
    bpy.ops.object.shade_smooth()
    reparent(o)
    reparent(t)

# Truffe : petit coussinet triangulaire au bout du museau
nose_y = max(v[1] for v in hv)
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=16, ring_count=8, location=(0, nose_y - 0.002, HEAD_C[2] - 0.0085))
o = bpy.context.active_object
o.name = 'Truffe'
o.scale = (0.0062, 0.0042, 0.0045)
o.data.materials.append(mat_nose)
bpy.ops.object.shade_smooth()
reparent(o)

# Moustaches : fines tiges blanches en éventail, et quelques poils au-dessus des yeux
mbw = B.MeshBuilder()


def tige(p0, d, L, r0=0.00045):
    d = V(d).normalized()
    a = d.orthogonal().normalized()
    b = d.cross(a).normalized()
    pts, fs = [], []
    seg = 6
    for i in range(seg + 1):
        t = i / seg
        p = V(p0) + d * L * t + V((0, 0, -0.012)) * t * t
        r = r0 * (1 - 0.8 * t)
        for k in range(3):
            th = 2 * math.pi * k / 3
            pts.append(tuple(p + (a * math.cos(th) + b * math.sin(th)) * r))
    for i in range(seg):
        for k in range(3):
            a0, b0 = i * 3 + k, i * 3 + (k + 1) % 3
            fs.append((a0, b0, b0 + 3, a0 + 3))
    base = len(mbw.verts)
    mbw.verts += pts
    mbw.faces += [tuple(base + j for j in f) for f in fs]
    mbw.cols += [(1, 1, 1, 0)] * len(pts)
    mbw.groups += ['tete'] * len(pts)


for sx in (1, -1):
    for k in range(5):
        z = HEAD_C[2] - 0.011 - 0.0035 * k
        tige((0.014 * sx, nose_y - 0.012, z), (sx * 1.0, 0.35 - 0.12 * k, 0.12 - 0.1 * k), 0.058 + 0.004 * (2 - abs(k - 2)))
    for k in range(2):
        tige((0.017 * sx, EYE[1] + 0.002, EYE[2] + 0.014 + 0.003 * k), (sx * 0.6, 0.6, 0.7), 0.03, 0.0003)
mbw.uvs = [(0.5, 0.5)] * sum(len(f) for f in mbw.faces)
B.skin(mbw.build('Moustaches', mat_whisk, c_tete), arm)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f'chat_{LOD}.blend'))
print(f'OK : out/chat_{LOD}.blend')
