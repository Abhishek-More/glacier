"""Blender 5: blender -b --python-exit-code 1 -P hip_turn.py [-- [pip|mpfb] [render]]."""
import json
import math
from pathlib import Path
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Quaternion, Vector

assets = Path(__file__).resolve().parent
sys.path.insert(0, str(assets))
from character import add_pip
from climbing import check_pose

variant = 'pip' if 'pip' in sys.argv else 'mpfb' if 'mpfb' in sys.argv else ''
label = {'pip': 'Pip', 'mpfb': 'MPFB', '': 'Crux Lab'}[variant]
out = assets.parent / 'out/bouldering' / f'Hip Turn - {label}'
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(assets / 'bouldering-wall.blend'), use_scripts=False)
scene = bpy.data.scenes['Hip Turn']
bpy.context.window.scene = scene
if variant == 'pip':
    objects = add_pip(scene, 'bouldering')
else:
    climber = assets / ('climber-mpfb.blend' if variant else 'climber.blend')
    with bpy.data.libraries.load(str(climber)) as (_, data):
        data.collections = ['Climber']
        data.texts = ['MB-Lab LICENSE']
    scene.collection.children.link(data.collections[0])
    data.texts[0].use_fake_user = True
    objects = scene.objects
# Keep the skinned shorts deterministic when jumping between shots. The
# unbaked cloth simulation needs consecutive frames and can explode on seeks.
if not variant:
    for garment in ('Bouldering shorts', 'Hips and thighs | collision'):
        modifiers = objects[garment].modifiers
        for modifier in list(modifiers):
            if modifier.type in ('CLOTH', 'COLLISION'):
                modifiers.remove(modifier)
bones = objects['Climber | rig'].pose.bones
cam = scene.camera
cam.data.lens = 40
cam.data.dof.use_dof = True
cam.data.dof.aperture_fstop = 3.8
scene.render.fps = 30
scene.frame_start, scene.frame_end = 1, 846
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.compression = 12
scene.render.filepath = str(out / 'frames' / 'shot_')
if variant == 'pip':
    scene.eevee.taa_render_samples = 12
    scene.render.use_persistent_data = True
else:
    scene.view_settings.exposure = 0.28
    objects['Rim'].data.energy = 85
    objects['Skylight'].data.color = (1, .80, .60)
    objects['Bounce'].data.energy = 16


def key(obj, prop, value, frame):
    setattr(obj, prop, value)
    obj.keyframe_insert(data_path=prop, frame=frame)


# Beat times in the original performance. The edit goes from the question
# directly to "Same climber", dropping 6.6 seconds of narrated play-by-play.
def frame(t):
    return round(30 * (t if t < 2 else t - 6.6)) + 1


hips, grip, pivot = (objects[name] for name in ('Hips', 'Grip.R', 'Pivot.R'))
finish = hips.location.copy()
catch = grip.location.copy()
foot = Quaternion((.194, -.460, .501, -.707)).normalized() @ objects['Toe edge.R'].rotation_quaternion.inverted()
neck = bones['neck'].rotation_quaternion.copy()
fingers = [(p, p.rotation_quaternion.copy()) for p in bones if p.name.endswith('_R')
           and p.name.startswith(('index', 'middle', 'ring', 'pinky')) and '00' not in p.name]

# Right shoe rotates around the point of rubber on the hold. Other three
# contacts are independent of the pelvis, so they don't slide on the wall.
for t, turn in [(0, 0), (1.83, 0), (8.96, 1), (11.78, 1), (12.57, 0),
                (19.61, 0), (20.49, 1), (27.92, 1), (28.55, 0), (30.43, 0), (31.19, 1)]:
    key(pivot, 'rotation_quaternion', foot.slerp(Quaternion(), turn), frame(t))
    key(objects['Knee guide.R'], 'location', Vector((.115, .267, .393)).lerp(Vector((.155, .071, .359)), turn), frame(t))

# Load, reach, recoil, transfer weight and settle. Small holds between attempts
# give the viewer time to compare the shoulder position from the same angle.
for t, turn, lift in [
    (0, 0, -.075), (.69, 0, .018), (1.11, 0, .009), (1.79, 0, -.092),
    (8.65, .08, -.07), (9.4, 1, 0), (9.66, 1, -.012), (10.86, 1, -.004),
    (11.81, 1, -.009), (12.89, 0, -.05), (14.16, 0, -.016), (15.64, 0, .009),
    (17.38, 0, -.004), (19.64, 0, -.026), (20.68, .08, -.055), (21.07, .12, -.062),
    (22.35, .93, -.054), (22.82, 1, -.045), (23.74, 1, -.014), (24.79, 1, 0),
    (25.19, 1, -.014), (26.54, 1, -.003), (27.65, 1, -.01), (28.62, 0, -.065),
    (29.53, 0, .014), (30.13, 0, .003), (30.55, 0, -.059), (31.65, 1, -.045),
    (32.49, 1, 0), (32.75, 1, -.012), (33.92, 1, 0), (34.77, 1, -.007),
]:
    pos = Vector((.032, .412, .947)).lerp(finish, turn)
    pos.z += lift
    key(hips, 'location', pos, frame(t))
    key(hips, 'rotation_quaternion', Quaternion((0, 0, 1), -.72 * (1 - turn)), frame(t))
    key(bones['neck'], 'rotation_quaternion', neck @ Quaternion((0, 1, 0), .48 * (1 - turn)), frame(t))

load = (-.355, .27, 1.833)
miss = (-.328, .212, 2.009)
ready = (-.36, .265, 1.918)
for t, point, curl in [
    (0, (-.304, .271, 1.84), 0), (.67, miss, 0), (1.08, (-.325, .22, 2.002), 0),
    (1.82, load, .25), (8.61, load, .25), (9.13, (-.461, .21, 2.123), 0),
    (9.41, catch, 1), (11.77, catch, 1), (11.98, (-.48, .19, 2.19), 0),
    (12.93, load, .25), (14.21, ready, 0), (15.6, miss, 0), (17.43, miss, 0),
    (18.35, ready, .15), (20.99, ready, 0), (22.55, (-.435, .212, 2.047), 0),
    (23.84, (-.464, .19, 2.159), 0), (24.74, catch, 1), (27.55, catch, 1),
    (27.81, (-.481, .182, 2.204), 0), (28.57, load, .25), (29.57, miss, 0),
    (30.15, miss, 0), (30.64, ready, .1), (31.89, (-.463, .205, 2.109), 0),
    (32.45, catch, 1), (34.77, catch, 1),
]:
    key(grip, 'location', point, frame(t))
    for digit, closed in fingers:
        key(digit, 'rotation_quaternion', Quaternion().slerp(closed, curl), frame(t))

# Focus, camera distance, azimuth and elevation. Interpolate in orbit space
# so the subject stays framed even through the long toe-to-shoulder move.
wide = (0, .16, 1.22, 3.55, .36, -.12)
hand = (-.434, .14, 2.055, 1.17, .28, -.14)
shots = [
    (0, 'Miss', (-.28, .22, 1.847, 1.82, .38, -.22)),
    (.89, '', hand), (1.25, '', (-.441, .14, 2.07, 1.12, .26, -.12)),
    (8.61, 'Same climber', wide), (10.79, '', (.006, .16, 1.22, 3.43, .28, -.10)),
    (11.72, 'What changed?', (0, .16, 1.24, 3.36, .24, -.09)),
    (12.55, 'Watch the hips', (0, .26, 1.055, 1.38, .56, .21)),
    (13.53, '', (0, .28, 1.08, 1.28, .64, .24)),
    (14.55, 'Square', (-.286, .25, 1.75, 2.08, .88, .23)),
    (17.49, '', (-.317, .22, 1.814, 1.98, 1.04, .25)),
    (18.09, 'Follow the leg', (-.215, .18, 1.14, 2.58, .67, .04)),
    (18.94, 'Toe pivot', (-.475, .118, .405, 1.036, .38, .07)),
    (20.66, '', (-.49, .126, .409, .94, .22, .06)),
    (21.54, 'Turn in', (-.14, .21, .898, 2.11, .56, .07)),
    (22.27, '', (-.062, .19, 1.116, 1.89, .65, .11)),
    (23.38, 'Shoulder', (-.257, .192, 1.735, 1.89, .84, .18)),
    (24.05, '', (-.287, .165, 1.846, 1.73, .73, .12)),
    (24.82, 'Catch', hand), (25.87, '', (-.45, .13, 2.08, 1.06, .24, -.15)),
    (26.72, 'Try both', wide), (28.34, '', (.002, .15, 1.21, 3.47, .29, -.10)),
    (32.6, '', (0, .16, 1.23, 3.43, .29, -.10)),
    (33.99, 'Match the opening', (-.28, .22, 1.847, 1.82, .38, -.22)),
    (34.77, '', (-.299, .22, 1.87, 1.75, .37, -.22)),
]
for t, name, _ in shots:
    if name:
        scene.timeline_markers.new(name, frame=frame(t))
for (start, _, a), (end, _, b) in zip(shots, shots[1:]):
    first, last = frame(start), frame(end)
    for f in range(first, last + 1):
        u = (f - first) / (last - first)
        u = u * u * (3 - 2 * u)
        x, y, z, radius, yaw, pitch = [v + (w - v) * u for v, w in zip(a, b)]
        offset = Vector((-math.sin(yaw) * math.cos(pitch), math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
        key(cam, 'location', Vector((x, y, z)) + radius * offset, f)
        key(cam, 'rotation_quaternion', (-offset).to_track_quat('-Z', 'Y'), f)
        key(cam.data.dof, 'focus_distance', radius, f)

scene.frame_set(1)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'Hip Turn.blend'), compress=True)

# Track the actual deformed joints, not the IK targets, for the telestration.
def project(point):
    p = world_to_camera_view(scene, cam, point)
    return [round(1080 * p.x), round(1920 * (1 - p.y))]


tracks = []
if variant == 'pip':
    planted = {name: list(objects[name].matrix_world.translation)
               for name in ('Grip.L', 'Pivot.L', 'Pivot.R')}
for f in range(1, scene.frame_end + 1):
    scene.frame_set(f)
    if variant == 'pip':
        check_pose(objects, f, planted)
    tracks.append({
        'hold': project(Vector((-.517, .07, 2.164))),
        'toe': project(pivot.matrix_world.translation),
        'left': project(bones['thigh_L'].head), 'right': project(bones['thigh_R'].head),
        'shoulder': project(bones['upperarm_R'].head),
    })
(out / 'tracking.json').write_text(json.dumps(tracks))
if 'render' in sys.argv:
    bpy.ops.render.render(animation=True)
else:
    scene.render.resolution_percentage = 40
    for t in (0, .8, 8.6, 9.7, 12.9, 15.7, 18.1, 19.5, 20.6, 22.2, 23.7, 25, 29.6, 32.7, 34):
        scene.frame_set(frame(t))
        scene.render.filepath = str(out / f'check-{frame(t):04}.png')
        bpy.ops.render.render(write_still=True)
