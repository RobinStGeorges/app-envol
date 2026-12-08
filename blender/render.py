"""Rendus de présentation (Cycles) : python render.py <blend> <dossier> [vues…]

Vues : face34, profil, dessus, face, dessous, tete, pose34, poseprofil
"""
import math
import os
import sys

import bpy
from mathutils import Vector, Euler

blend, outdir = sys.argv[-2] if len(sys.argv) > 2 and not sys.argv[-1].startswith('-') else None, None
args = [a for a in sys.argv[1:] if not a.endswith('.py')]
blend, outdir, views = args[0], args[1], args[2:] or ['face34', 'profil', 'dessus', 'tete', 'pose34', 'poseprofil']
os.makedirs(outdir, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=blend)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = int(os.environ.get('SAMPLES', 96))
sc.cycles.use_denoising = False
sc.cycles.transparent_max_bounces = 48  # plumes superposées avec transparence
sc.cycles.max_bounces = 6
sc.render.resolution_x = int(os.environ.get('RX', 1000))
sc.render.resolution_y = int(os.environ.get('RY', 760))
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
sc.view_settings.exposure = -0.35

# Monde : ciel doux + fond dégradé neutre
w = bpy.data.worlds.new('Studio')
sc.world = w
w.use_nodes = True
nt = w.node_tree
bg = nt.nodes['Background']
sky = nt.nodes.new('ShaderNodeTexSky')
try:
    sky.sky_type = 'NISHITA'
    sky.sun_elevation = math.radians(35)
except Exception:
    pass
mix = nt.nodes.new('ShaderNodeMixRGB')
lp = nt.nodes.new('ShaderNodeLightPath')
grad = nt.nodes.new('ShaderNodeRGB')
grad.outputs[0].default_value = (0.62, 0.68, 0.74, 1)
nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs[0])
nt.links.new(sky.outputs[0], mix.inputs[1])
nt.links.new(grad.outputs[0], mix.inputs[2])
nt.links.new(mix.outputs[0], bg.inputs[0])
bg.inputs[1].default_value = 0.12


def light(name, typ, loc, energy, size, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, typ)
    ld.energy = energy
    ld.color = color
    if typ == 'AREA':
        ld.size = size
    o = bpy.data.objects.new(name, ld)
    sc.collection.objects.link(o)
    o.location = loc
    d = Vector((0, 0, 0.3)) - Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


light('Principale', 'AREA', (-14, 16, 18), 1400, 12, (1.0, 0.97, 0.92))
light('Contre-jour', 'AREA', (10, -16, 9), 900, 8, (0.85, 0.9, 1.0))
light('Débouchage', 'AREA', (16, 6, -6), 250, 10, (0.95, 0.95, 1.0))

cam_d = bpy.data.cameras.new('Caméra')
cam_d.lens = 90
cam = bpy.data.objects.new('Caméra', cam_d)
sc.collection.objects.link(cam)
sc.camera = cam

arm = bpy.data.objects['Squelette']
wings = [o for o in bpy.data.objects if o.name.startswith('Aile')]


def set_pose(folded):
    for o in wings:
        if o.data.shape_keys:
            o.data.shape_keys.key_blocks['aile_repliee'].value = 1.0 if folded else 0.0
    # Pattes rentrées en vol, posées sinon.
    for side in ('R', 'L'):
        pb = arm.pose.bones[f'cuisse.{side}']
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0) if folded else (math.radians(-75), 0, 0)
        pb2 = arm.pose.bones[f'tarse.{side}']
        pb2.rotation_mode = 'XYZ'
        pb2.rotation_euler = (0, 0, 0) if folded else (math.radians(-60), 0, 0)
    bpy.context.view_layer.update()


def look(cam_pos, target, lens=90):
    cam.location = cam_pos
    cam.rotation_euler = (Vector(target) - Vector(cam_pos)).to_track_quat('-Z', 'Y').to_euler()
    cam_d.lens = lens


VIEWS = {
    # nom : (posé ?, position caméra, cible, focale)
    'face34': (False, (-30, 34, 22), (0, 0.5, 0.6), 85),
    'profil': (False, (-48, 2, 4), (0, 0.4, 0.5), 85),
    'dessus': (False, (0, -4, 52), (0, -0.3, 0.5), 85),
    'face': (False, (0, 50, 6), (0, 0, 0.6), 85),
    'dessous': (False, (8, 10, -48), (0, -0.3, 0.3), 85),
    'tete': (True, (-9, 13, 4.5), (0.0, 2.6, 1.0), 110),
    'pose34': (True, (-22, 22, 8), (0, 0, -0.2), 90),
    'poseprofil': (True, (-34, 1, 2), (0, 0, -0.3), 90),
    'posedos': (True, (18, -24, 16), (0, -0.4, 0.2), 90),
}
for v in views:
    folded, pos, tgt, lens = VIEWS[v]
    k = float(os.environ.get('SCALE', 1))  # oiseau plus petit : on rapproche la caméra
    pos, tgt = tuple(c * k for c in pos), tuple(c * k for c in tgt)
    set_pose(folded)
    look(pos, tgt, lens)
    sc.render.filepath = os.path.join(outdir, f'{v}.png')
    bpy.ops.render.render(write_still=True)
    print('rendu', v)
