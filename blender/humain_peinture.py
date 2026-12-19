"""Pièces annexes (mains placées au poignet, chaussure gauche en miroir, jupe, yeux) et couleurs des matières
de Robin et Justine (build_humain.py)."""
import math

import bpy
import numpy as np

import builder as B
import humain_formes as HF
from textures import srgb

# Couleurs (sRGB) d'après les photos : costume bleu marine, chemise bleu ciel, nœud papillon en bois,
# baskets marron à semelle blanche ; robe rose à corsage de dentelle, gilet blanc matelassé, escarpins noirs.
COUL = {
    'robin': {
        HF.PEAU: '#e6b99c', HF.VESTE: '#233f7a', HF.REVERS: '#1d356a', HF.CHEMISE: '#a9c6ea', HF.PANTALON: '#22397a',
        HF.BOUTON: '#121a30', HF.POCHETTE: '#e9eef6', HF.CHEVEUX: '#3a2a1f', HF.BARBE: '#45322a', HF.LEVRES: '#b27466',
        HF.SEMELLE: '#efe9df', HF.CHAUSSURE: '#9a6440', HF.SOURCIL: '#33251c', HF.BOIS: '#a8703f', HF.NOEUD: '#2b5aa6',
        HF.LACET: '#e8dccb', HF.COL: '#1d356a',
    },
    'justine': {
        HF.PEAU: '#ecbfa3', HF.GILET: '#f3f0ea', HF.DENTELLE: '#eaa0b0', HF.ROBE: '#e396a6', HF.CHEVEUX: '#4a2f22',
        HF.LEVRES: '#c2626c', HF.SEMELLE: '#1b1a1d', HF.CHAUSSURE: '#19181c', HF.TALON: '#141316', HF.BRIDE: '#141316',
        HF.SOURCIL: '#3d281d', HF.PERLE: '#f6f3ee',
    },
}

TRANSFORMS = {}


def local_points(obj, v):
    """Points dans le repère où la pièce a été sculptée (mains, chaussure gauche)."""
    T = TRANSFORMS.get(obj.name)
    if T is None:
        return v
    R, t, mirror = T
    w = v.copy()
    if mirror:
        w[:, 0] = -w[:, 0]
    return (w - t) @ R  # R orthonormée : inverse = transposée


def _apply(obj, fn):
    me = obj.data
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    co = fn(co.reshape(-1, 3))
    me.vertices.foreach_set('co', co.astype(np.float32).ravel())
    me.update()


def mirror_x(obj):
    """Pièce gauche : miroir de la droite (x → -x), triangles remis à l'endroit."""
    _apply(obj, lambda c: c * np.array([-1, 1, 1], np.float32))
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.flip_normals()
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.select_set(False)
    R, t, _ = TRANSFORMS.get(obj.name, (np.eye(3, dtype=np.float32), np.zeros(3, np.float32), False))
    TRANSFORMS[obj.name] = (R, t, True)


def place_main(obj, P, side):
    """La main sculptée (paume vers +X local, doigts vers -Z, pouce du côté -Y) est posée au poignet droit,
    dans l'axe de l'avant-bras, paume vers la cuisse et pouce vers l'avant ; la gauche est son miroir."""
    d = P.dir_avbras
    zw = -d
    out = np.array([1.0, 0.0, 0.0]) - d * d[0]
    xw = -out / np.linalg.norm(out)
    yw = np.cross(zw, xw)
    R = np.stack([xw, yw, zw], axis=1).astype(np.float32)
    t = (P.poignet - d * 0.008).astype(np.float32)
    _apply(obj, lambda c: c @ R.T + t)
    TRANSFORMS[obj.name] = (R, t, False)
    if side < 0:
        mirror_x(obj)


def jupe(P, coll, target):
    """Jupe évasée à plis : surface extérieure et intérieure (4 mm) réunies à l'ourlet, en anneaux."""
    prof = HF.jupe_profil(P)
    nseg = max(24, int(math.sqrt(target / 4) * 2.2))
    nseg -= nseg % 2
    rows = []
    zs = np.array([z for z, _, _ in prof])
    # Rééchantillonne le profil (plus d'anneaux).
    nr = max(6, int(target / (4 * nseg)) + 2)
    for i in range(nr):
        u = i / (nr - 1)
        z = zs[0] + (zs[-1] - zs[0]) * u
        rx = np.interp(-z, -zs, [a for _, a, _ in prof])
        ry = np.interp(-z, -zs, [b for _, _, b in prof])
        rows.append((z, rx, ry, u))
    verts, faces, labels = [], [], []
    for layer, off in ((0, 0.0), (1, -0.004)):
        for z, rx, ry, u in rows:
            for j in range(nseg):
                a = 2 * math.pi * j / nseg
                pleat = 1 + 0.05 * u * math.sin(a * 14) + 0.012 * u * math.sin(a * 5 + 1.3)
                x = (rx * pleat + off) * math.sin(a)
                y = (ry * pleat + off) * math.cos(a)
                verts.append((x, y, z))
    n_layer = len(rows) * nseg
    for layer in (0, 1):
        base = layer * n_layer
        for i in range(len(rows) - 1):
            for j in range(nseg):
                a = base + i * nseg + j
                b = base + i * nseg + (j + 1) % nseg
                c = b + nseg
                dd = a + nseg
                faces.append((a, dd, c, b) if layer == 0 else (a, b, c, dd))
    # Ourlet : relie l'extérieur et l'intérieur.
    last = len(rows) - 1
    for j in range(nseg):
        a = last * nseg + j
        b = last * nseg + (j + 1) % nseg
        faces.append((a, b, n_layer + b, n_layer + a))
    me = bpy.data.meshes.new('jupe')
    me.from_pydata(verts, [], faces)
    me.validate()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    obj = B.link(bpy.data.objects.new('jupe', me), coll)
    obj['label'] = HF.ROBE
    return obj


def oeil(P, side, coll, target):
    """Globe oculaire (blanc, iris, pupille) tourné vers l'avant, un peu vers l'extérieur."""
    robin = P.nom == 'robin'
    c, r = HF.oeil_centre(P, side)
    c = np.asarray(c, np.float64)
    seg = max(12, int(math.sqrt(target / 2)) * 2)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=seg, ring_count=seg // 2, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = f'oeil.{"R" if side > 0 else "L"}'
    for cc in o.users_collection:
        cc.objects.unlink(o)
    coll.objects.link(o)
    me = o.data
    # Pôle +Z de la sphère → regard (avant, 6° vers l'extérieur, 3° vers le bas).
    gaze = np.array([side * math.sin(math.radians(6)), math.cos(math.radians(6)), -math.sin(math.radians(3))])
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    z = np.array([0, 0, 1.0])
    v = np.cross(z, gaze)
    s_ = np.linalg.norm(v)
    cth = float(z @ gaze)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    R = np.eye(3) + K + K @ K * ((1 - cth) / (s_ * s_))
    pol = np.arccos(np.clip(co[:, 2] / r, -1, 1))
    co = co @ R.T + c
    me.vertices.foreach_set('co', co.astype(np.float32).ravel())
    me.update()
    iris = srgb('#5c4129') if robin else srgb('#4f3622')
    cols = np.where((pol < 0.2)[:, None], np.array([0.03, 0.025, 0.02]), np.where((pol < 0.5)[:, None], iris, srgb('#f2eee8')))
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    c4 = np.ones((len(me.vertices), 4), np.float32)
    c4[:, :3] = B.to_linear(cols)
    ca.data.foreach_set('color', c4.ravel())
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o['cols'] = 1
    o['label'] = HF.PEAU
    o['gaze'] = [float(g) for g in gaze]
    return o


def couleurs(perso, lab, v, n):
    """Couleur (sRGB) par sommet selon la matière, avec un peu de variation (aperçu sans texture)."""
    table = COUL[perso]
    out = np.tile(srgb(table[HF.PEAU]), (len(lab), 1)).astype(np.float32)
    for k, hexa in table.items():
        out[lab == k] = srgb(hexa)
    return out
