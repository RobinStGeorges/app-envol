"""Construction d'un oiseau détaillé dans Blender (bpy) : corps sculpté par loft, plumes individuelles
en géométrie 3D (courbure, vexille creusé, torsion, rachis), ailes articulées sur squelette, queue en
éventail, pattes avec écailles, doigts et griffes, yeux avec iris/pupille/cornée, bec en deux mandibules.

Unités : cm. Repère Blender : X = droite de l'oiseau, Y = avant, Z = haut.
"""
import math
import random
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.kdtree import KDTree

V = Vector


# =============================================================================================
# Utilitaires

def clean_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def new_collection(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def catmull(points, t):
    """Interpolation Catmull-Rom d'une liste de tuples (t ∈ [0, 1])."""
    n = len(points) - 1
    f = t * n
    i = min(int(f), n - 1)
    u = f - i
    p0 = np.array(points[max(i - 1, 0)], float)
    p1 = np.array(points[i], float)
    p2 = np.array(points[i + 1], float)
    p3 = np.array(points[min(i + 2, n)], float)
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)


def to_linear(c):
    """sRGB (0–1) → linéaire : les attributs de couleur de Blender sont stockés en linéaire."""
    c = np.clip(np.asarray(c, dtype=np.float64), 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


class MeshBuilder:
    """Accumule sommets / faces / UV / couleurs / poids d'os, puis crée un objet Blender."""

    def __init__(self):
        self.verts, self.faces, self.uvs, self.cols, self.groups = [], [], [], [], []
        self.normals = None  # normales personnalisées par sommet (plumes de contour : normale du corps)
        self.morph = None  # positions « aile repliée » (même nombre de sommets), si utilisé

    def add(self, verts, faces, uvs, col=(1, 1, 1, 1), group=None, morph=None, normal=None):
        base = len(self.verts)
        if normal is not None:
            if self.normals is None:
                self.normals = [None] * base
            self.normals += [tuple(normal)] * len(verts)
        elif self.normals is not None:
            self.normals += [None] * len(verts)
        self.verts += [tuple(v) for v in verts]
        self.faces += [tuple(base + i for i in f) for f in faces]
        for f in faces:
            self.uvs += [uvs[i] for i in f]  # UV par coin de face
        self.cols += [col] * len(verts)
        self.groups += [group] * len(verts)
        if morph is not None:
            if self.morph is None:
                self.morph = [None] * base
            self.morph += [tuple(v) for v in morph]
        elif self.morph is not None:
            self.morph += [tuple(v) for v in verts]

    def build(self, name, material, coll=None, smooth=True):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.verts, [], self.faces)
        uv = me.uv_layers.new(name='UVMap')
        for i, l in enumerate(uv.data):
            l.uv = self.uvs[i]
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        cols = np.array(self.cols, dtype=np.float64).reshape(-1, 4)
        cols[:, :3] = to_linear(cols[:, :3])
        ca.data.foreach_set('color', cols.astype(np.float32).ravel())
        me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
        me.materials.append(material)
        me.update()
        if self.normals is not None:
            # Ombrage continu : chaque plume prend la normale de la surface du corps sous elle.
            me.validate()
            vn = [V(n) if n is not None else me.vertices[i].normal.copy() for i, n in enumerate(self.normals)]
            me.normals_split_custom_set_from_vertices([tuple(n.normalized()) for n in vn])
        obj = link(bpy.data.objects.new(name, me), coll)
        names = set()
        for g in self.groups:
            if isinstance(g, str):
                names.add(g)
            elif isinstance(g, dict):
                names.update(g.keys())
        vg = {n: obj.vertex_groups.new(name=n) for n in sorted(names)}
        # Regroupe les sommets par (os, poids) pour des appels groupés (beaucoup plus rapide).
        buckets = {}
        for i, g in enumerate(self.groups):
            if isinstance(g, str):
                buckets.setdefault((g, 1.0), []).append(i)
            elif isinstance(g, dict):
                for k, w in g.items():
                    buckets.setdefault((k, round(w, 3)), []).append(i)
        for (k, w), idx in buckets.items():
            vg[k].add(idx, w, 'REPLACE')
        if self.morph is not None:
            # Fill None (vertices added before the first morph) with base positions.
            obj.shape_key_add(name='Base', from_mix=False)
            sk = obj.shape_key_add(name='aile_repliee', from_mix=False)
            for i, p in enumerate(self.morph):
                sk.data[i].co = p if p is not None else self.verts[i]
        return obj


# =============================================================================================
# Matériaux

def mat_plumes(name, atlas, normal, rough, irise=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(atlas)
    tex.interpolation = 'Cubic'
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(tex.outputs['Color'], mul.inputs[6])
    nt.links.new(vc.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    # Découpe nette (glTF : alphaMode MASK).
    rnd = nt.nodes.new('ShaderNodeMath')
    rnd.operation = 'ROUND'
    nt.links.new(tex.outputs['Alpha'], rnd.inputs[0])
    nt.links.new(rnd.outputs[0], bsdf.inputs['Alpha'])
    nmt = nt.nodes.new('ShaderNodeTexImage')
    nmt.image = bpy.data.images.load(normal)
    nmt.image.colorspace_settings.name = 'Non-Color'
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = 0.6
    nt.links.new(nmt.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    rt = nt.nodes.new('ShaderNodeTexImage')
    rt.image = bpy.data.images.load(rough)
    rt.image.colorspace_settings.name = 'Non-Color'
    nt.links.new(rt.outputs['Color'], bsdf.inputs['Roughness'])
    # Lustre des plumes (reflet doux rasant).
    bsdf.inputs['Sheen Weight'].default_value = 0.06
    bsdf.inputs['Sheen Roughness'].default_value = 0.45
    bsdf.inputs['Specular IOR Level'].default_value = 0.12
    if irise:
        # Plumes à couleur structurelle (colibri) : reflet plus net et film mince (iridescence).
        # Le jeu reconnaît ces matériaux à leur nom (« irisé ») et leur applique l'iridescence de Three.js.
        mr = nt.nodes.new('ShaderNodeMath')
        mr.operation = 'MULTIPLY'
        mr.inputs[1].default_value = 0.55
        nt.links.new(rt.outputs['Color'], mr.inputs[0])
        nt.links.new(mr.outputs[0], bsdf.inputs['Roughness'])
        bsdf.inputs['Specular IOR Level'].default_value = 0.55
        bsdf.inputs['Thin Film Thickness'].default_value = 420
        bsdf.inputs['Thin Film IOR'].default_value = 1.45
        bsdf.inputs['Sheen Weight'].default_value = 0.0
    m.surface_render_method = 'DITHERED'
    m.use_backface_culling = False
    return m


def mat_simple(name, color, rough=0.6, coat=0.0, vertex=False, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Coat Weight'].default_value = coat
    if vertex:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        nt.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    return m


def mat_oeil(name, iris):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(iris)
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.25
    b.inputs['Coat Weight'].default_value = 1.0  # cornée : reflet net
    b.inputs['Coat Roughness'].default_value = 0.02
    return m


# =============================================================================================
# Plume : géométrie 3D

def feather_geometry(L, W, uvbox, bend=0.12, fold=0.08, twist=0.0, rows=10, cols=(-1, -0.5, 0, 0.5, 1),
                     rachis_r=0.0, lift_tip=0.0, side_curve=0.0):
    """Plume dans son repère local : longueur sur +Y, largeur sur X (vexille externe vers +X), normale +Z.

    bend : courbure vers le bas le long de la plume (fraction de L) ; fold : vexille creusé (bords plus bas) ;
    twist : torsion progressive (rad) ; side_curve : plume incurvée latéralement (fraction de L).
    Renvoie (sommets, faces, uv). Le rachis 3D (tube effilé) est ajouté si rachis_r > 0.
    """
    u0, v0, u1, v1 = uvbox
    verts, faces, uvs = [], [], []
    nc = len(cols)
    for r in range(rows + 1):
        t = r / rows
        yy = t * L
        zc = -bend * L * t * t + lift_tip * L * t ** 3
        xc = side_curve * L * t * t
        ang = twist * t
        ca, sa = math.cos(ang), math.sin(ang)
        for s in cols:
            x = s * W / 2
            z = -fold * W * (abs(s) ** 1.6)
            # torsion autour de l'axe de la plume
            xr, zr = x * ca - z * sa, x * sa + z * ca
            verts.append((xc + xr, yy, zc + zr))
            uvs.append((u0 + (s * 0.5 + 0.5) * (u1 - u0), v0 + t * (v1 - v0)))
    for r in range(rows):
        for c in range(nc - 1):
            a = r * nc + c
            faces.append((a, a + 1, a + nc + 1, a + nc))
    if rachis_r > 0:
        # Tube à 4 pans le long de l'axe, effilé, légèrement au-dessus du vexille.
        base = len(verts)
        sides = 4
        for r in range(rows + 1):
            t = r / rows
            yy = t * L
            zc = -bend * L * t * t + lift_tip * L * t ** 3
            xc = side_curve * L * t * t
            rad = rachis_r * (1 - 0.88 * t) + 0.004
            for k in range(sides):
                a = 2 * math.pi * k / sides + math.pi / 4
                verts.append((xc + math.cos(a) * rad * 1.2, yy, zc + rad * 0.6 + math.sin(a) * rad))
                uvs.append((u0 + 0.5 * (u1 - u0), v0 + t * (v1 - v0)))
        for r in range(rows):
            for k in range(sides):
                a = base + r * sides + k
                b = base + r * sides + (k + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        # Calamus (tuyau nu) prolongeant la base sous la peau.
        cb = len(verts)
        for r, t in enumerate((-0.08, 0.0)):
            for k in range(sides):
                a = 2 * math.pi * k / sides + math.pi / 4
                rad = rachis_r * 1.3
                verts.append((math.cos(a) * rad, t * L, math.sin(a) * rad))
                uvs.append((u0 + 0.5 * (u1 - u0), v0 + 0.01 * (v1 - v0)))
        for k in range(sides):
            a, b = cb + k, cb + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    return verts, faces, uvs


def frame(base, direction, up, mirror=False):
    """Matrice locale → monde : Y = direction, Z ≈ up ; X = côté du vexille externe."""
    y = V(direction).normalized()
    z = (V(up) - y * V(up).dot(y)).normalized()
    x = y.cross(z)
    if mirror:
        x = -x
    m = Matrix((x, y, z)).transposed()
    return m, V(base)


def place(verts, rot, origin):
    return [tuple(rot @ V(p) + origin) for p in verts]


# =============================================================================================
# Corps : loft le long d'une colonne courbe

def body_mesh(profil, rings=40, sections=72, couleur=None, coll=None, material=None, subdiv=2, relief=0.03):
    pts = []
    for i in range(sections + 1):
        t = i / sections
        y, zc, a, b = catmull(profil, t)
        a, b = max(a, 0), max(b, 0)
        pts.append((y, zc, a, b))
    verts, faces = [], []
    for (y, zc, a, b) in pts:
        for k in range(rings):
            th = 2 * math.pi * k / rings
            c, s = math.cos(th), math.sin(th)
            e = 2.3  # superellipse : section un peu « carrée », plus organique qu'un cercle
            cx = math.copysign(abs(c) ** (2 / e), c)
            sz = math.copysign(abs(s) ** (2 / e), s)
            zb = b * sz * (1.06 if s < 0 else 0.98)  # ventre plus plein
            verts.append((a * cx, y, zc + zb))
    for i in range(sections):
        for k in range(rings):
            a = i * rings + k
            b = i * rings + (k + 1) % rings
            faces.append((a, b, b + rings, a + rings))
    # Pôles (bout de la queue, front)
    tail = len(verts)
    verts.append((0, pts[0][0] - 0.05, pts[0][1]))
    for k in range(rings):
        faces.append((tail, (k + 1) % rings, k))
    nose = len(verts)
    verts.append((0, pts[-1][0] + 0.02, pts[-1][1]))
    last = sections * rings
    for k in range(rings):
        faces.append((nose, last + k, last + (k + 1) % rings))
    me = bpy.data.meshes.new('corps')
    me.from_pydata(verts, [], faces)
    # Normales vers l'extérieur (surface fermée) : indispensable pour les motifs dessus/dessous et le sens des plumes.
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    obj = link(bpy.data.objects.new('Corps', me), coll)
    if material:
        me.materials.append(material)
    sub = obj.modifiers.new('Subdivision', 'SUBSURF')
    sub.levels = sub.render_levels = subdiv
    # Légers reliefs organiques.
    tex = bpy.data.textures.new('relief_corps', 'CLOUDS')
    tex.noise_scale = 0.5 * relief / 0.03
    disp = obj.modifiers.new('Relief', 'DISPLACE')
    disp.texture = tex
    disp.strength = relief
    disp.mid_level = 0.5
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier='Subdivision')
    bpy.ops.object.modifier_apply(modifier='Relief')
    obj.select_set(False)
    if couleur:
        me = obj.data
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        n = len(me.vertices)
        co = np.empty(n * 3, np.float32)
        no = np.empty(n * 3, np.float32)
        me.vertices.foreach_get('co', co)
        me.vertices.foreach_get('normal', no)
        co, no = co.reshape(-1, 3), no.reshape(-1, 3)
        cols = np.ones((n, 4), np.float32)
        for i in range(n):
            cols[i, :3] = to_linear(couleur(co[i], no[i]))
        ca.data.foreach_set('color', cols.ravel())
    return obj


def sample_surface(obj, spacing_fn, seed=3, exclude=None, density=0.006):
    """Points répartis sur la surface (tirage pondéré par l'aire puis élagage de Poisson)."""
    rnd = random.Random(seed)
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    tris = [(f.verts[0].co.copy(), f.verts[1].co.copy(), f.verts[2].co.copy(), f.normal.copy()) for f in bm.faces]
    bm.free()
    areas = np.array([((b - a).cross(c - a)).length / 2 for a, b, c, _ in tris])
    cum = np.cumsum(areas)
    total = cum[-1]
    cands = []
    n = int(total / density)  # très dense, élagué ensuite
    for _ in range(n):
        i = int(np.searchsorted(cum, rnd.random() * total))
        a, b, c, nrm = tris[min(i, len(tris) - 1)]
        r1, r2 = rnd.random(), rnd.random()
        if r1 + r2 > 1:
            r1, r2 = 1 - r1, 1 - r2
        p = a + (b - a) * r1 + (c - a) * r2
        if exclude and exclude(p):
            continue
        cands.append((p, nrm))
    kd = KDTree(len(cands))
    for i, (p, _) in enumerate(cands):
        kd.insert(p, i)
    kd.balance()
    taken = np.zeros(len(cands), bool)
    removed = np.zeros(len(cands), bool)
    out = []
    order = list(range(len(cands)))
    rnd.shuffle(order)
    for i in order:
        if removed[i]:
            continue
        p, nrm = cands[i]
        r = spacing_fn(np.array(p), np.array(nrm))
        for (_, j, _) in kd.find_range(p, r):
            removed[j] = True
        out.append((p, nrm))
    return out


# =============================================================================================
# Squelette

def armature(bones, coll=None):
    """bones : liste (nom, tête, queue, parent). Crée l'armature au repos (ailes déployées)."""
    arm = bpy.data.armatures.new('Squelette')
    obj = link(bpy.data.objects.new('Squelette', arm), coll)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for name, head, tail, parent in bones:
        b = arm.edit_bones.new(name)
        b.head, b.tail = V(head), V(tail)
        b.roll = 0
        if parent:
            b.parent = eb[parent]
            b.use_connect = (V(head) - eb[parent].tail).length < 1e-4
        eb[name] = b
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.select_set(False)
    arm.display_type = 'STICK'
    return obj


def skin(obj, arm_obj):
    obj.parent = arm_obj
    m = obj.modifiers.new('Squelette', 'ARMATURE')
    m.object = arm_obj
