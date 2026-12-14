"""Build Patch's first local animation candidate. Run Blender with --factory-startup.

The provider mesh/rig remains preserved under assets/patch/source. This script
corrects parenting, adds ear controls, tunes materials, and authors in-place clips.
It does not replace a hand-authored topology/weight pass or real-device QA.
"""
import bpy
import json
import math
from pathlib import Path
from mathutils import Vector, Quaternion

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'assets/patch'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(OUT/'source/tripo-rig-v1/model.glb'))
mesh = max((o for o in bpy.data.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
rig = next(o for o in bpy.data.objects if o.type=='ARMATURE')
for o in list(bpy.data.objects):
    if o not in (mesh,rig): bpy.data.objects.remove(o,do_unlink=True)
mesh.name='Patch'; mesh.data.name='PatchSurface'; rig.name='PatchRig'; rig.data.name='PatchSkeleton'
names = {
 'tripo::Root':'root', 'bone_1':'pelvis.base', 'tripo::0_Right_Limb_0':'pelvis',
 'tripo::0_Right_Limb_1':'hind.upper.L','tripo::0_Right_Limb_2':'hind.lower.L','tripo::0_Right_Limb_3':'hind.paw.L',
 'bone_6':'hind.upper.R','bone_7':'hind.lower.R','bone_8':'hind.paw.R',
 'bone_9':'tail.01','bone_10':'tail.02','tripo::Tail_0':'tail.03','bone_12':'tail.04','bone_13':'tail.05','bone_14':'tail.tip',
 'tripo::Spine_0':'spine','tripo::Head_0':'neck','tripo::Head_1':'head',
 'tripo::Head_2':'front.shoulder.L','tripo::0_Left_Limb_0':'front.upper.L','tripo::0_Left_Limb_1':'front.lower.L','tripo::0_Left_Limb_2':'front.paw.L',
 'bone_22':'front.shoulder.R','bone_23':'front.upper.R',
}
for old,new in names.items(): rig.data.bones[old].name=new
bpy.context.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb=rig.data.edit_bones
for name in ('front.shoulder.L','front.shoulder.R'): eb[name].parent=eb['spine']; eb[name].use_connect=False
# Complete the short right-front chain omitted by the automatic rig.
eb['front.upper.R'].tail=(.237,-.135,-.333)
for name,head,tail,parent in [
 ('front.lower.R',(.237,-.135,-.333),(.269,-.159,-.436),'front.upper.R'),
 ('front.paw.R',(.269,-.159,-.436),(.316,-.17,-.475),'front.lower.R'),
 ('ear.L',(.23,.23,.255),(.235,.25,.46),'head'),
 ('ear.R',(.22,-.13,.255),(.235,-.14,.45),'head'),
]:
    b=eb.new(name); b.head=head; b.tail=tail; b.parent=eb[parent]
bpy.ops.object.mode_set(mode='OBJECT')
for name in ('front.lower.R','front.paw.R','ear.L','ear.R'): mesh.vertex_groups.new(name=name)
# Head shell must be rigid. Keep the original neck blend only near the socket.
head_group=mesh.vertex_groups['head']
for v in mesh.data.vertices:
    weights={mesh.vertex_groups[g.group].name:g.weight for g in v.groups}
    x,y,z=v.co
    replacement=None
    if weights.get('head',0)>.8:
        replacement={'head':1.0}
        if z>.30 and x<.36:
            ear='ear.L' if y>.10 else 'ear.R'
            if (y>.15 or y<-.055):
                w=min(1,max(0,(z-.30)/.055)); replacement={'head':1-w,ear:w}
    if weights.get('front.upper.R',0)>.5 and z<-.30:
        if z<-.43: replacement={'front.paw.R':1}
        else:
            w=min(1,max(0,(-z-.30)/.065)); replacement={'front.upper.R':1-w,'front.lower.R':w}
    if replacement:
        for group in mesh.vertex_groups: group.remove([v.index])
        for name,w in replacement.items():
            if w>0: mesh.vertex_groups[name].add([v.index],w,'REPLACE')
for p in mesh.data.polygons: p.use_smooth=True

# One atlas material; conservative normal strength and local emissive pixels.
mat=mesh.data.materials[0]; mat.name='PatchGraphite'
nodes=mat.node_tree.nodes; links=mat.node_tree.links
bsdf=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
bsdf.inputs['Coat Weight'].default_value=.16
bsdf.inputs['Coat Roughness'].default_value=.3
for n in nodes:
    if n.type=='NORMAL_MAP': n.inputs['Strength'].default_value=.4
base_link=next(l for l in links if l.to_node==bsdf and l.to_socket.name=='Base Color')
base_socket=base_link.from_socket
sep=nodes.new('ShaderNodeSeparateColor'); links.new(base_socket,sep.inputs[0])
def mathnode(operation,a,b):
    n=nodes.new('ShaderNodeMath'); n.operation=operation
    for i,v in enumerate((a,b)):
        if isinstance(v,(int,float)): n.inputs[i].default_value=v
        else: links.new(v,n.inputs[i])
    return n.outputs[0]
warm=mathnode('GREATER_THAN',mathnode('SUBTRACT',sep.outputs[0],sep.outputs[2]),.25)
bright=mathnode('GREATER_THAN',sep.outputs[0],.42)
mask=mathnode('MULTIPLY',warm,bright)
links.new(base_socket,bsdf.inputs['Emission Color'])
links.new(mathnode('MULTIPLY',mask,.65),bsdf.inputs['Emission Strength'])
# Bake the same simple color mask to a compact emissive atlas for glTF.
import numpy as np
base_image=base_link.from_node.image
for im in list(bpy.data.images):
    if im.size[0]>1024: im.scale(1024,1024)
pixels=np.array(base_image.pixels[:],dtype=np.float32).reshape(-1,4)
emask=((pixels[:,0]-pixels[:,2]>.25)&(pixels[:,0]>.42)).astype(np.float32)
ep=pixels.copy(); ep[:,:3]*=emask[:,None]; ep[:,3]=1
em=bpy.data.images.new('PatchEmission',width=1024,height=1024,alpha=False)
em.pixels.foreach_set(ep.flatten()); em.pack()
en=nodes.new('ShaderNodeTexImage'); en.image=em
for link in list(bsdf.inputs['Emission Strength'].links): links.remove(link)
bsdf.inputs['Emission Strength'].default_value=.65
links.new(en.outputs['Color'],bsdf.inputs['Emission Color'])
for im in bpy.data.images:
    if im.size[0]: im.pack()

scene=bpy.context.scene; scene.render.fps=30
def reset():
    for p in rig.pose.bones:
        p.rotation_mode='QUATERNION'; p.rotation_quaternion=(1,0,0,0); p.location=(0,0,0); p.scale=(1,1,1)
def rotate(name,axis,angle):
    p=rig.pose.bones[name]
    local=rig.data.bones[name].matrix_local.to_3x3().inverted()@Vector(axis)
    p.rotation_quaternion=Quaternion(local,math.radians(angle))
clips={
 'rest':(1,{}),
 'attend':(30,{'head':((0,1,0),-7),'ear.L':((1,0,0),-5),'ear.R':((1,0,0),5)}),
 'look_left':(36,{'head':((0,0,1),16)}),
 'look_right':(36,{'head':((0,0,1),-16)}),
 'point_left':(48,{'head':((0,0,1),12),'tail.02':((0,0,1),-18),'tail.03':((1,0,0),-18),'tail.04':((1,0,0),-10)}),
 'point_right':(48,{'head':((0,0,1),-12),'tail.02':((0,0,1),18),'tail.03':((1,0,0),18),'tail.04':((1,0,0),10)}),
 'point_up':(48,{'head':((0,1,0),-9),'tail.02':((0,1,0),14),'tail.04':((0,1,0),14)}),
 'thinking':(72,{'head':((1,0,0),8),'ear.R':((1,0,0),-9),'tail.04':((1,0,0),12)}),
 'explain':(72,{'head':((0,0,1),9),'tail.03':((1,0,0),-13),'ear.L':((1,0,0),4)}),
 'acknowledge':(36,{'head':((0,1,0),8)}),
 'settle':(42,{'head':((0,1,0),5),'tail.04':((1,0,0),-7)}),
 'idle_ear_flick':(36,{'ear.L':((1,0,0),-12),'ear.R':((1,0,0),5)}),
 'playful_tilt':(66,{'head':((1,0,0),14),'tail.03':((1,0,0),-16),'ear.L':((1,0,0),-9)}),
 'travel_in_place':(30,{}),
}
manifest={'schemaVersion':1,'character':'Patch','application':'Yacht Club','status':'animation-candidate',
          'coordinateSystem':'glTF +Y up; model forward +X','headBone':'head','tailTipBone':'tail.tip',
          'clips':[],'limitations':['Automatic mesh remains soft at some panel seams.',
          'No independent eyelid/eye controls yet; no blink or lip sync.',
          'Point clips are bounded accents; runtime targeting needs clamped offsets and a UI connector.',
          'Real iPad Safari, PWA and sustained performance testing remain required.']}
for name,(duration,targets) in clips.items():
    reset(); rig.animation_data_create(); action=bpy.data.actions.new(name); rig.animation_data.action=action
    for frame in range(1,duration+1):
        reset(); t=(frame-1)/max(1,duration-1)
        envelope=math.sin(math.pi*t)**2
        for bone,(axis,angle) in targets.items():
            factor=envelope
            if name in ('explain','acknowledge'): factor*=math.cos(t*math.pi*4)
            rotate(bone,axis,angle*factor)
        if name=='travel_in_place':
            for i,leg in enumerate(('front.upper.L','hind.upper.R','front.upper.R','hind.upper.L')):
                phase=t*math.tau+(0 if i<2 else math.pi)
                rotate(leg,(0,1,0),math.sin(phase)*9)
        for p in rig.pose.bones: p.keyframe_insert(data_path='rotation_quaternion',frame=frame,group=p.name)
    action.use_fake_user=True
    track=rig.animation_data.nla_tracks.new(); track.name=name
    strip=track.strips.new(name,1,action); strip.action_frame_start=1; strip.action_frame_end=max(2,duration)
    track.mute=True
    manifest['clips'].append({'name':name,'durationSeconds':max(1,duration-1)/30,'loop':name=='travel_in_place','returnsToRest':True})
rig.animation_data.action=None; reset(); scene.frame_set(1)
scene.frame_end=72
bpy.ops.object.select_all(action='DESELECT'); mesh.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active=rig
(OUT/'runtime').mkdir(exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'patch.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUT/'runtime/patch.glb'),export_format='GLB',use_selection=True,
    export_animations=True,export_animation_mode='ACTIONS',export_force_sampling=True,
    export_anim_slide_to_zero=True,export_skins=True,export_all_influences=False,
    export_image_format='AUTO',export_yup=True)
manifest['bones']=len(rig.data.bones)
manifest['triangles']=sum(len(p.vertices)-2 for p in mesh.data.polygons)
manifest['bytes']=(OUT/'runtime/patch.glb').stat().st_size
(OUT/'runtime/manifest.json').write_text(json.dumps(manifest,indent=2))
print(json.dumps({k:manifest[k] for k in ('bones','triangles','bytes')}))
