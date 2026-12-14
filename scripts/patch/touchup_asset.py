"""Second, repeatable art pass on the preserved local-v1 scene.

Builds a low-poly clean visor, a procedural neutral-eye fallback texture, and a
beveled perimeter. Runtime expressions replace the visor's static material.
Run after build_asset.py, preserving that output in source/local-v1 first.
"""
import bpy, math, json
import numpy as np
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'assets/patch'
bpy.ops.wm.open_mainfile(filepath=str(OUT/'source/local-v1/patch.blend'))
rig=bpy.data.objects['PatchRig']; body=bpy.data.objects['Patch']
# Keep existing atlas wear. Angle-split normals restore hard silhouettes instead
# of globally smoothing every mechanical corner; no subdivision is added.
for edge in body.data.edges: edge.use_edge_sharp=False
import bmesh
bm=bmesh.new();bm.from_mesh(body.data)
for e in bm.edges:
    if len(e.link_faces)==2 and e.calc_face_angle()>math.radians(52):e.smooth=False
bm.to_mesh(body.data);bm.free()

def material(name,color,metal,rough):
    m=bpy.data.materials.new(name);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Metallic'].default_value=metal;p.inputs['Roughness'].default_value=rough
    return m

def point(u,v,depth=0):
    y=u*math.sqrt(1-.22*v*v);z=v*math.sqrt(1-.22*u*u)
    return (.498-.125*y*y-.025*z*z+depth,.025+.31*y,.107+.115*z)

verts=[];faces=[];uvs=[];nx=32;ny=16
for j in range(ny+1):
    for i in range(nx+1):
        u=i/nx;v=j/ny;verts.append(point(u*2-1,v*2-1));uvs.append((u,v))
for j in range(ny):
    for i in range(nx):
        a=j*(nx+1)+i;faces.append((a,a+1,a+nx+2,a+nx+1))
def skinned_object(name,verts,faces,mat):
    data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.update()
    obj=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(obj)
    obj.parent=rig;obj.matrix_world=body.matrix_world.copy();obj.data.materials.append(mat)
    obj.vertex_groups.new(name='head').add(list(range(len(verts))),1,'REPLACE')
    mod=obj.modifiers.new('Rigid head attachment','ARMATURE');mod.object=rig
    for p in data.polygons:p.use_smooth=True
    return obj
visor_mat=material('PatchVisor',(.009,.012,.02),.08,.3)
visor=skinned_object('PatchVisor',verts,faces,visor_mat)
uv=visor.data.uv_layers.new(name='FaceUV')
for loop in visor.data.loops:uv.data[loop.index].uv=uvs[loop.vertex_index]

# Procedural vector-style neutral eyes, created from ellipse masks. Original
# generated textures are not edited. Preserve this standalone GLB fallback.
w,h=512,256
y,x=np.mgrid[0:h,0:w];u=x/(w-1);v=y/(h-1)
rgb=np.zeros((h,w,4),dtype=np.float32);rgb[:,:,:3]=(.009,.012,.02);rgb[:,:,3]=1
em=np.zeros_like(rgb);em[:,:,3]=1
for center in (.29,.71):
    eye=((u-center)/.069)**2+((v-.53)/.375)**2
    pupil=((u-center-.010)/.043)**2+((v-.588)/.275)**2
    mask=(eye<1)&(pupil>1)
    rgb[mask,:3]=(1,.49,.09);em[mask,:3]=(1,.49,.09)
    shine=((u-center+.018)/.012)**2+((v-.760)/.040)**2<1
    rgb[shine,:3]=(1,.93,.72);em[shine,:3]=(1,.93,.72)
nose=((u-.5)/.024)**2+((v-.23)/.025)**2<1
rgb[nose,:3]=(1,.32,.06);em[nose,:3]=(1,.32,.06)
(OUT/'textures').mkdir(exist_ok=True)
for name,array,socket in [('face-neutral',rgb,'Base Color'),('face-emission',em,'Emission Color')]:
    im=bpy.data.images.new(name,width=w,height=h,alpha=False);im.pixels.foreach_set(array.ravel());
    im.filepath_raw=str(OUT/'textures'/f'{name}.png');im.file_format='PNG';im.save();im.pack()
    tex=visor_mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im
    visor_mat.node_tree.links.new(tex.outputs['Color'],visor_mat.node_tree.nodes['Principled BSDF'].inputs[socket])
visor_mat.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=.8

# Slim metal bevel around the panel, defined by two perimeter loops.
boundary=[]
for i in range(nx):boundary.append((-1+2*i/nx,-1))
for j in range(ny):boundary.append((1,-1+2*j/ny))
for i in range(nx):boundary.append((1-2*i/nx,1))
for j in range(ny):boundary.append((-1,1-2*j/ny))
rimverts=[point(u*s,v*s,d) for s,d in [(1.025,-.008),(1,.001),(.987,.001)] for u,v in boundary]
count=len(boundary);rimfaces=[]
for band in range(2):
    for i in range(count):
        j=(i+1)%count;rimfaces.append((band*count+i,band*count+j,(band+1)*count+j,(band+1)*count+i))
rim=skinned_object('PatchVisorRim',rimverts,rimfaces,material('PatchBrushedRim',(.12,.14,.18),.8,.32))
# Old eyes/visor are buried under the replacement where they protruded.
for vertex in body.data.vertices:
    x,y,z=vertex.co
    yn=(y-.025)/.31;zn=(z-.107)/.115
    if abs(yn)<1.12 and abs(zn)<1.18 and x>.24:
        ceiling=.498-.125*yn*yn-.025*zn*zn-.028
        vertex.co.x=min(x,ceiling)

bpy.ops.object.select_all(action='DESELECT')
for obj in (body,rig,visor,rim):obj.select_set(True)
bpy.context.view_layer.objects.active=rig
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'patch.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUT/'runtime/patch.glb'),export_format='GLB',use_selection=True,
    export_animations=True,export_animation_mode='ACTIONS',export_force_sampling=True,
    export_anim_slide_to_zero=True,export_skins=True,export_all_influences=False,export_image_format='AUTO',export_yup=True)
manifest=json.loads((OUT/'source/local-v1/manifest.json').read_text())
manifest['triangles']=sum(len(p.vertices)-2 for o in (body,visor,rim) for p in o.data.polygons)
manifest['bytes']=(OUT/'runtime/patch.glb').stat().st_size
manifest['materials']=3
manifest['face']={'mesh':'PatchVisor','uv':'FaceUV','runtime':'tools/patch-preview/eye-display.js','fallback':'textures/face-neutral.png','mode':'procedural eye masks; no GPU text'}
manifest['limitations']=[s for s in manifest['limitations'] if 'eyelid' not in s]
manifest['limitations'].append('Eye expressions require runtime mask material; standalone GLB has a neutral-eye fallback. No lip sync.')
(OUT/'runtime/manifest.json').write_text(json.dumps(manifest,indent=2))
print(json.dumps({k:manifest[k] for k in ('triangles','bytes','materials')}))
