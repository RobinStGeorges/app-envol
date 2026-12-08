"""Rendus du chat (Cycles, vérification de la géométrie, sans fourrure) : python render.py <blend> <dossier> [vues…]

Vues : face34, profil, dessus, face, dessous, tete, pose34, poseprofil
"""
import math
import os
import sys

import bpy
from mathutils import Vector, Euler

blend, outdir = sys.argv[-2] if len(sys.argv) > 2 and not sys.argv[-1].startswith('-') else None, None
args = [a for a in sys.argv[1:] if not a.endswith('.py')]
blend, outdir, views = args[0], args[1], args[2:] or ['face34', 'profil', 'dessus', 'tete', 'marche', 'dos']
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
sc.view_settings.exposure = -0.8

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


light('Principale', 'AREA', (-4, 5, 6), 160, 4, (1.0, 0.99, 0.97))
light('Contre-jour', 'AREA', (3, -5, 3), 90, 3, (0.85, 0.9, 1.0))
light('Débouchage', 'AREA', (5, 2, 0.5), 30, 3, (0.95, 0.95, 1.0))

cam_d = bpy.data.cameras.new('Caméra')
cam_d.lens = 90
cam = bpy.data.objects.new('Caméra', cam_d)
sc.collection.objects.link(cam)
sc.camera = cam

arm = bpy.data.objects['Squelette']
print('groupes corps :', len(bpy.data.objects['Corps'].vertex_groups), 'modifs', [m.type for m in bpy.data.objects['Corps'].modifiers])


def look(cam_pos, target, lens=90):
    cam.location = cam_pos
    cam.rotation_euler = (Vector(target) - Vector(cam_pos)).to_track_quat('-Z', 'Y').to_euler()
    cam_d.lens = lens


def pose(name):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0)
    if name == 'marche':  # test des poids : une patte avant levée, une arrière tendue, queue relevée
        arm.pose.bones['bras.R'].rotation_euler = (math.radians(-35), 0, 0)
        arm.pose.bones['avantbras.R'].rotation_euler = (math.radians(70), 0, 0)
        arm.pose.bones['cuisse.L'].rotation_euler = (math.radians(30), 0, 0)
        for i in range(1, 5):
            arm.pose.bones[f'queue.{i}'].rotation_euler = (math.radians(25), 0, 0)
        arm.pose.bones['tete'].rotation_euler = (0, 0, math.radians(20))
    bpy.context.view_layer.update()


T = (0, 0, 0.17)
VIEWS = {
    'face34': ('repos', (-1.3, 1.5, 0.75), (0, 0.0, 0.17), 85),
    'profil': ('repos', (-2.1, 0.0, 0.25), (0, -0.08, 0.17), 85),
    'dessus': ('repos', (0, -0.08, 2.3), (0, -0.08, 0.15), 85),
    'tete': ('repos', (-0.25, 0.65, 0.33), (0, 0.25, 0.29), 110),
    'marche': ('marche', (-1.5, 0.9, 0.6), (0, -0.05, 0.17), 85),
    'dos': ('repos', (1.2, -1.6, 0.8), (0, -0.1, 0.17), 85),
}
for v in views:
    p, pos, tgt, lens = VIEWS[v]
    pose(p)
    look(pos, tgt, lens)
    sc.render.filepath = os.path.join(outdir, f'{v}.png')
    bpy.ops.render.render(write_still=True)
    print('rendu', v)
