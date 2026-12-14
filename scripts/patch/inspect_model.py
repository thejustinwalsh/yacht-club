"""Run with Blender --background --python this.py -- input.glb output_directory."""
import bpy
import json
import sys
from pathlib import Path
from mathutils import Vector

source, destination = sys.argv[sys.argv.index('--') + 1:]
destination = Path(destination)
destination.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
custom_shapes = {p.custom_shape for o in bpy.data.objects if o.type == 'ARMATURE' for p in o.pose.bones if p.custom_shape}
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in custom_shapes]
for o in custom_shapes: o.hide_render = True
rigs = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
report = {
    'meshes': [{
        'name': o.name, 'vertices': len(o.data.vertices),
        'triangles': sum(len(p.vertices)-2 for p in o.data.polygons),
        'materials': [s.material.name for s in o.material_slots if s.material],
        'maxInfluences': max((len(v.groups) for v in o.data.vertices), default=0),
    } for o in meshes],
    'rigs': [{
        'name': o.name,
        'bones': [{'name': b.name, 'parent': b.parent.name if b.parent else None,
                   'head': list(b.head_local), 'tail': list(b.tail_local)} for b in o.data.bones],
    } for o in rigs],
    'images': [{'name': i.name, 'size': list(i.size)} for i in bpy.data.images],
    'actions': [a.name for a in bpy.data.actions],
}
(destination/'inspection.json').write_text(json.dumps(report, indent=2))
points = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
low = Vector(tuple(min(p[i] for p in points) for i in range(3)))
high = Vector(tuple(max(p[i] for p in points) for i in range(3)))
center = (low+high)*0.5
size = max(high-low)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.render.resolution_x = 768
scene.render.resolution_y = 768
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.13,0.14,0.17,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.7
scene.view_settings.view_transform = 'AgX'
bpy.ops.object.camera_add()
camera = bpy.context.object
camera.data.type = 'ORTHO'
camera.data.ortho_scale = size*1.28
scene.camera = camera
for name, offset, power, color in [
    ('Key', (2,-3,4), 500, (1,0.86,0.75)),
    ('Fill', (-3,-1,2), 350, (0.65,0.73,1)),
    ('Rim', (1,3,3), 650, (1,0.9,0.7)),
]:
    bpy.ops.object.light_add(type='AREA', location=center+Vector(offset)*size)
    light = bpy.context.object
    light.name = name
    light.data.energy = power*size*size
    light.data.color = color
    light.data.shape = 'DISK'
    light.data.size = size*3
    light.rotation_euler = (center-light.location).to_track_quat('-Z','Y').to_euler()
for name, offset in [('front',(0,-3,0.8)),('back',(0,3,0.8)),('side',(3,0,0.6)),('three-quarter',(2,-3,1.2))]:
    camera.location = center+Vector(offset)*size
    camera.rotation_euler = (center-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str((destination/(name+'.png')).resolve())
    bpy.ops.render.render(write_still=True)
print(json.dumps({'inspection':str(destination/'inspection.json'), 'triangles':sum(m['triangles'] for m in report['meshes'])}))
