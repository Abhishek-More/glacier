"""Blender 5: bake the Mixamo Ch44 Golf Drive and Poly Haven course for local renders."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

fbx, panorama, output = map(Path, sys.argv[sys.argv.index('--') + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
bpy.ops.import_scene.fbx(filepath=str(fbx.resolve()))
rig = next(o for o in scene.objects if o.type == 'ARMATURE')
scene.frame_end = int(rig.animation_data.action.frame_range[1])
scene.frame_set(1)

# Keep albedo and normal detail, not the FBX importer's glow and inverted gloss maps.
for mat in bpy.data.materials:
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    for name in ('Emission Color', 'Specular IOR Level', 'Roughness'):
        for link in list(shader.inputs[name].links):
            tree.links.remove(link)
    shader.inputs['Emission Strength'].default_value = 0
    shader.inputs['Roughness'].default_value = 0.68
    shader.inputs['Metallic'].default_value = 0.15
for image in bpy.data.images:
    if not image.name.endswith('Render Result') and image.size[0] > 1024:
        image.scale(1024, 1024)
        image.pack()

# The FBX has no club. Bake a rigid shaft from the two palms, using wrist rotation
# except at impact, where the retargeted hands would leave it above the ball.
def bone(name):
    return rig.matrix_world @ rig.pose.bones['mixamorig:' + name].matrix


def grip():
    return (bone('LeftHandMiddle1').translation + bone('RightHandMiddle1').translation) / 2


rest = bone('RightHand').inverted()
head = Vector((-0.94, 0.25, 0.04))
axis = (head - grip()).normalized()
length = (head - grip()).length
parts = []
for radius, depth, z, color in [(0.009, length, length / 2, (0.16, 0.19, 0.22)),
                                (0.016, 0.28, 0, (0.02, 0.025, 0.035)),
                                (0.068, 0, length, (0.025, 0.035, 0.055))]:
    if depth:
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=radius, depth=depth, location=(0, 0, z))
    else:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=radius, location=(0, 0, z))
        bpy.context.object.scale = (1, 0.88, 0.57)
    part = bpy.context.object
    mat = bpy.data.materials.new('Driver')
    mat.use_nodes = True
    inputs = mat.node_tree.nodes['Principled BSDF'].inputs
    inputs['Base Color'].default_value = (*color, 1)
    inputs['Metallic'].default_value = 0.7
    inputs['Roughness'].default_value = 0.24
    part.data.materials.append(mat)
    parts.append(part)
for part in parts:
    part.select_set(True)
bpy.ops.object.join()
club = bpy.context.object
club.name = 'Driver'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
club.rotation_mode = 'QUATERNION'
for frame in range(1, scene.frame_end + 1):
    scene.frame_set(frame)
    club.location = grip()
    direction = (bone('RightHand') @ rest).to_3x3() @ axis
    if frame == 36:
        direction = Vector((-0.99, 0, 0.04)) - club.location
    club.rotation_quaternion = direction.to_track_quat('Z', 'Y')
    club.keyframe_insert('location')
    club.keyframe_insert('rotation_quaternion')

# Rotate the whole drive to play up +Y (glTF -Z), with the ball at the origin.
anchor = bpy.data.objects.new('Tee', None)
scene.collection.objects.link(anchor)
for obj in list(scene.objects):
    if obj != anchor and not obj.parent:
        obj.parent = anchor
anchor.rotation_euler.z = math.pi
anchor.location.x = -0.99

# Project the photographed fairway onto flat ground below the horizon and a
# distant dome above it. The camera can dolly without sliding the turf underfoot.
image = bpy.data.images.load(str(panorama.resolve()))
mesh = bpy.data.meshes.new('Limpopo')
course = bpy.data.objects.new('Course', mesh)
scene.collection.objects.link(course)
for name, shader_type in [('Turf', 'ShaderNodeBsdfPrincipled'), ('Sky', 'ShaderNodeEmission')]:
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = image
    shader = tree.nodes.new(shader_type)
    tree.links.new(texture.outputs[0], shader.inputs[0])
    if name == 'Turf':
        shader.inputs['Roughness'].default_value = 1
        shader.inputs['Specular IOR Level'].default_value = 0
    tree.links.new(shader.outputs[0], tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    mesh.materials.append(material)

segments = 192
vertices, uvs, faces = [], [], []
angles = [-math.pi / 2 + (math.pi / 2 - 0.005) * j / 96 for j in range(97)]
angles += [math.pi / 2 * j / 48 for j in range(49)]
for ring, elevation in enumerate(angles):
    radius = min(310, -1.55 / math.tan(elevation)) if elevation < 0 else 310 * math.cos(elevation)
    z = 0 if elevation < 0 else 1.55 + 310 * math.sin(elevation)
    for i in range(segments + 1):
        angle = math.tau * i / segments
        vertices.append((radius * math.sin(angle), radius * math.cos(angle) - 4.4, z))
        uvs.append((0.354 + i / segments, 0.5 + elevation / math.pi))
        if not i or not ring:
            continue
        k = len(vertices) - 1
        faces.append((k - segments - 2, k - segments - 1, k, k - 1))
mesh.from_pydata(vertices, [], faces)
uv = mesh.uv_layers.new()
for loop in mesh.loops:
    uv.data[loop.index].uv = uvs[loop.vertex_index]
for face in mesh.polygons:
    face.material_index = int(face.index >= 96 * segments)
scene.frame_set(1)
bpy.ops.export_scene.gltf(filepath=str(output.resolve()), export_format='GLB', export_image_format='JPEG',
                          export_image_quality=90, export_animation_mode='SCENE', export_anim_scene_split_object=False,
                          export_frame_range=True, export_force_sampling=True, export_skins=True)
