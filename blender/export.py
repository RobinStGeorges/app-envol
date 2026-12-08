"""Export glTF (.glb) de la mésange + statistiques de géométrie."""
import os, sys, bpy
blend, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=blend)
tris, stats = 0, []
dg = bpy.context.evaluated_depsgraph_get()
for o in bpy.data.objects:
    if o.type == 'MESH':
        me = o.evaluated_get(dg).to_mesh()
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        tris += n
        stats.append((o.name, n, len(o.vertex_groups), bool(o.data.shape_keys)))
        o.evaluated_get(dg).to_mesh_clear()
for s in sorted(stats, key=lambda x: -x[1]):
    print(f'{s[0]:28s} {s[1]:7d} triangles  os={s[2]:2d}  morph={s[3]}')
print('TOTAL', tris, 'triangles ;', len([b for b in bpy.data.armatures['Squelette'].bones]), 'os')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_skins=True, export_morph=True, export_apply=False,
                          export_image_format='WEBP', export_vertex_color='ACTIVE', export_yup=True)
print('export', out, os.path.getsize(out) // 1024, 'Ko')
