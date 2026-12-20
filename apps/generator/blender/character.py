"""Shared Pip rig. Run with Blender --python character.py -- <niche> to export an editable cast member."""
import argparse
from pathlib import Path
import re
import sys

import bpy
from mathutils import Color, Matrix, Vector

assets = Path(__file__).resolve().parent


def _stand(objects):
    """Rest the spine, plant the soles at Z=0 and put the grip origins in the palms."""
    bones = objects['Climber | rig'].pose.bones
    for bone in bones:
        bone.matrix_basis = Matrix.Identity(4)
    objects['Hips'].location = (0, 0, .975)
    objects['Pelvis anchor'].matrix_basis = Matrix.Translation((0, 0, -.99)) @ bones['pelvis'].bone.matrix_local
    for side, sign in [('L', 1), ('R', -1)]:
        pivot = objects[f'Pivot.{side}']
        pivot.location = (.19 * sign, 0, 0)
        foot = bones[f'foot_{side}'].bone.matrix_local.copy()
        foot.translation.z -= .00256  # Lowest point of the outlined sole in bind pose.
        objects[f'Toe edge.{side}'].matrix_basis = Matrix.Translation(-pivot.location) @ foot
        objects[f'Knee guide.{side}'].location = (.19 * sign, -.5, .54)

        grip = objects[f'Grip.{side}']
        wrist = objects[f'Wrist.{side}']
        hand = bones[f'hand_{side}'].matrix.copy()
        glove = objects[f'Glove.{side}']
        center = glove.matrix_world @ (sum(map(Vector, glove.bound_box), Vector()) / 8)
        grip.location = (.31 * sign, -.09, .89)
        grip.rotation_quaternion = (1, 0, 0, 0)
        down = (center - hand.translation).rotation_difference(Vector((0, 0, -1)))
        hand.translation -= center
        wrist.matrix_basis = down.to_matrix().to_4x4() @ hand
        objects[f'Elbow guide.{side}'].location = (.41 * sign, .36, 1.1)


def add_pip(scene, niche, *, shirt=None, logo=None):
    """Append independent controls and materials. Return objects keyed by their original names."""
    if shirt is not None and not re.fullmatch('#[0-9a-fA-F]{6}', shirt):
        raise ValueError('shirt must be #RRGGBB')
    if logo is not None:
        logo = Path(logo).expanduser().resolve(strict=True)
    with bpy.data.libraries.load(str(assets / 'climber-pip.blend')) as (source, data):
        names = source.objects
        data.objects = names.copy()
        data.collections = ['Climber']
    kit = data.collections[0]
    scene.collection.children.link(kit)
    objects = dict(zip(names, data.objects, strict=True))
    if niche != 'bouldering':
        kit.name = 'Pip'
        kit.asset_data.description = 'Pip | Pose Hips, Grip.L/R and Pivot.L/R. Place the whole character with Move climber.'
        kit['Usage'] = kit.asset_data.description
        for tag in list(kit.asset_data.tags):
            if tag.name in ('Bouldering', 'Crux Lab'):
                kit.asset_data.tags.remove(tag)
        kit.asset_data.tags.new(niche)
        bag = objects['Chalk bag'].users_collection[0]
        for name, obj in list(objects.items()):
            if obj.name in bag.objects or name.startswith('Bag hanger'):
                bpy.data.objects.remove(objects.pop(name), do_unlink=True)
        bpy.data.collections.remove(bag)
        scene.view_layers[0].update()
        _stand(objects)

    materials = objects['Pip | kit'].data.materials
    jersey, trim = materials[3], materials[4]
    tree = jersey.node_tree
    texture = next(node for node in tree.nodes if node.type == 'TEX_IMAGE')
    mix = next(node for node in tree.nodes if node.type == 'MIX_RGB')
    if shirt:
        color = Color(tuple(c / 255 for c in bytes.fromhex(shirt[1:]))).from_srgb_to_scene_linear()
        jersey.diffuse_color = mix.inputs[1].default_value = (*color, 1)
        trim.diffuse_color = (*(color * .44), 1)
        trim.node_tree.nodes['Emission'].inputs['Color'].default_value = trim.diffuse_color
    if logo:
        texture.image = bpy.data.images.load(str(logo))
        texture.image.pack()
    elif niche != 'bouldering':
        tree.nodes['Emission'].inputs['Color'].default_value = mix.inputs[1].default_value
        tree.nodes.remove(mix)
        tree.nodes.remove(texture)
    scene.view_layers[0].update()
    return objects


def check_reach(objects, frame):
    """Call after scene.frame_set; an unreachable IK target otherwise silently slips."""
    rig = objects['Climber | rig']
    for side in 'LR':
        for joint, target in [('hand', 'Wrist'), ('foot', 'Toe edge')]:
            bone = rig.pose.bones[f'{joint}_{side}']
            goal = objects[f'{target}.{side}'].matrix_world.translation
            if (rig.matrix_world @ bone.head - goal).length > .001:
                raise ValueError(f'Frame {frame}: {bone.name} cannot reach {target}.{side}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('niche')
    parser.add_argument('--shirt')
    parser.add_argument('--logo')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    if not re.fullmatch('[a-z0-9]+(-[a-z0-9]+)*', args.niche):
        parser.error('expected a lowercase niche slug')
    output = assets.parent / 'out' / args.niche / 'Pip.blend'
    output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    pip = add_pip(scene, args.niche, shirt=args.shirt, logo=args.logo)
    check_reach(pip, scene.frame_current)
    bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
