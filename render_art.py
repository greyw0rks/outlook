import bpy, math, random, sys
from mathutils import Vector

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
random.seed(8)

def material(name, color, metallic=0.2, roughness=0.27, emission=0):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*color,1)
    mat.use_nodes=True
    node=mat.node_tree.nodes.get('Principled BSDF')
    for key, value in {'Base Color':(*color,1), 'Metallic':metallic, 'Roughness':roughness,
                       'Emission Color':(*color,1), 'Emission Strength':emission}.items():
        node.inputs[key].default_value=value
    return mat

violet=material('Iris',(.24,.093,.87),.46)
dark=material('Indigo',(.048,.022,.21),.5)
lavender=material('Lavender',(.47,.33,1),.35)
lime=material('Citron',(.59,1,.13),.23,.25,.3)
cream=material('Soft light',(.83,1,.47),.2,.26,.4)
blue=material('Ice',(.13,.67,1),.3,.23,.12)
pink=material('Peach',(.99,.31,.58),.34)

def finish(obj, mat, bevel=0):
    obj.data.materials.append(mat)
    if bevel:
        mod=obj.modifiers.new('Round edges','BEVEL'); mod.width=bevel; mod.segments=4
        obj.modifiers.new('Normals','WEIGHTED_NORMAL')
    else:
        for face in obj.data.polygons: face.use_smooth=True
    return obj

def block(pos, scale, mat, bevel=.13):
    bpy.ops.mesh.primitive_cube_add(size=1,location=pos)
    obj=bpy.context.object; obj.dimensions=scale
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return finish(obj,mat,bevel)

def disk(pos, radius, depth, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=radius,depth=depth,location=pos)
    return finish(bpy.context.object,mat,min(depth*.3,.1))

def ring(pos, radius, tube, mat, rotation=(0,0,0)):
    bpy.ops.mesh.primitive_torus_add(major_segments=96,minor_segments=24,major_radius=radius,minor_radius=tube,location=pos,rotation=rotation)
    return finish(bpy.context.object,mat)

disk((0,0,-.29),2.46,.43,dark)
disk((0,0,-.05),2.53,.22,violet)
disk((0,0,.095),2.38,.12,lavender)
disk((0,0,.158),2.25,.047,dark)
ring((0,0,.187),2.21,.026,blue)
ring((0,0,-.19),2.45,.038,lavender)

for index,h in enumerate([.53,.92,1.55,2.25]):
    x=(index-1.5)*.77
    block((x,-.2,.23+h/2),(.6,.74,h),[violet,lavender,blue,lime][index])
    block((x,-.583,.23+h-.16),(.36,.035,.055),[lavender,blue,cream,cream][index],.015)

portal_rotation=(math.radians(78),math.radians(1),math.radians(-16))
ring((0,.79,1.93),1.57,.167,violet,portal_rotation)
ring((0,.735,1.93),1.34,.06,lavender,portal_rotation)

def tube(points,radius,mat):
    curve=bpy.data.curves.new('Trajectory','CURVE'); curve.dimensions='3D'
    curve.bevel_depth=radius; curve.bevel_resolution=5
    spline=curve.splines.new('POLY'); spline.points.add(len(points)-1)
    for point, coords in zip(spline.points,points): point.co=(*coords,1)
    ob=bpy.data.objects.new('Trajectory',curve); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat)

tube([(-1.47,-.68,1.14),(-.62,-.68,1.63),(.02,-.68,1.48),(.84,-.68,2.37),(1.5,-.68,3.04)],.074,lime)
tube([(1.02,-.68,2.89),(1.5,-.68,3.04),(1.4,-.68,2.55)],.074,lime)
for x,y,z,mat,size in [(-2.68,.12,1.57,blue,.28),(2.59,.44,1.7,pink,.31),(-1.96,.3,3.13,lime,.17),(2.02,.3,3.48,blue,.16),(2.75,-.4,.65,lavender,.13),(-2.39,-.8,.62,lavender,.11)]:
    ob=block((x,y,z),(size,size,size),mat,.035)
    ob.rotation_euler=(random.random(),random.random(),random.random())

def aim(obj,p): obj.rotation_euler=(Vector(p)-obj.location).to_track_quat('-Z','Y').to_euler()
def light(pos,power,color,size):
    bpy.ops.object.light_add(type='AREA',location=pos)
    obj=bpy.context.object; obj.data.energy=power; obj.data.color=color; obj.data.shape='DISK'; obj.data.size=size
    aim(obj,(0,0,1.25))

light((-3,-5,7),850,(.80,.85,1),5)
light((4,-1,6),920,(.59,.4,1),4)
light((0,4,5),1250,(.24,.57,1),4)
light((3,-5,2),200,(.79,1,.39),3)
bpy.ops.object.camera_add(location=(5.3,-11.9,7.5))
camera=bpy.context.object; aim(camera,(0,0,1.63)); camera.data.type='ORTHO'; camera.data.ortho_scale=6.98
scene=bpy.context.scene; scene.camera=camera; scene.render.engine='CYCLES'; scene.cycles.samples=30
scene.cycles.use_denoising=True
scene.world.use_nodes=True; scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.34
scene.render.resolution_x=820; scene.render.resolution_y=700; scene.render.resolution_percentage=100
scene.render.film_transparent=True; scene.render.image_settings.file_format='WEBP'
scene.render.image_settings.color_mode='RGBA'; scene.render.image_settings.quality=87
scene.render.filepath=sys.argv[-1]; bpy.ops.render.render(write_still=True)
output_dir=__import__('pathlib').Path(sys.argv[-1]).parent
for obj in list(bpy.context.scene.objects):
    if obj.type in {'MESH','CURVE'}: bpy.data.objects.remove(obj,do_unlink=True)
camera.data.ortho_scale=4.75
aim(camera,(0,0,1.2))
scene.render.resolution_x=360
scene.render.resolution_y=350
scene.cycles.samples=16

def render_asset(name):
    scene.render.filepath=str(output_dir / (name+'.webp'))
    bpy.ops.render.render(write_still=True)
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'MESH','CURVE'}: bpy.data.objects.remove(obj,do_unlink=True)

disk((0,0,.05),1.46,.3,dark)
disk((0,0,.23),1.35,.15,violet)
disk((0,0,.39),.92,.21,lavender)
block((0,0,1.28),(.88,.38,.88),violet,.15).rotation_euler.y=math.pi/4
ring((0,0,1.31),.91,.10,lavender,(math.pi/2,0,0))
tube([(0,-.35,1.95),(.19,-.35,1.51),(.65,-.35,1.31),(.19,-.35,1.11),(0,-.35,.67),(-.19,-.35,1.11),(-.65,-.35,1.31),(-.19,-.35,1.51),(0,-.35,1.95)],.065,lime)
render_asset('trophy')

disk((0,0,.05),1.52,.32,dark)
for index,height in enumerate([.66,1.24,.47]):
    x=(index-1)*.85
    block((x,-.03,.21+height/2),(.77,.83,height),[blue,violet,pink][index])
    ring((x,-.04,.30+height),.22,.05,lime if index==1 else lavender)
render_asset('podium')

disk((0,0,.04),1.4,.29,dark)
disk((0,0,.21),1.32,.13,violet)
for index in range(3):
    card=block((0,.37-index*.32,1.12+index*.17),(1.56,.15,1.78),[blue,lavender,violet][index],.11)
    card.rotation_euler.y=(index-1)*.19
for index in range(3):
    block((.11,-.38,1.18+index*.28),(.83,.06,.095),lime if index==2 else lavender,.035)
    block((-.46,-.38,1.18+index*.28),(.115,.06,.115),lime,.025)
render_asset('quiz')
