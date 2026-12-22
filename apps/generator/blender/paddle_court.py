"""Paddle IQ portrait court, in metres. Call court() in an empty Blender scene."""

from itertools import pairwise
from math import cos, pi, sin, sqrt
from pathlib import Path
import sys

import bpy
from mathutils import Color, Vector as V

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from character import add_pip
from pickleball import Player, RADIUS, netheight


def court():
    s = bpy.context.scene
    r = s.render
    r.engine = 'BLENDER_EEVEE'
    s.eevee.taa_render_samples = 8
    r.resolution_x = 1080
    r.resolution_y = 1920
    r.resolution_percentage = 100
    r.fps = 24
    r.image_settings.color_mode = 'RGB'
    r.image_settings.compression = 10
    s.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('Indoor court')
    world.color = (0.2, 0.25, 0.34)
    s.world = world

    def node(name, data=None, parent=None, pos=(0, 0, 0)):
        o = bpy.data.objects.new(name, data)
        s.collection.objects.link(o)
        o.parent = parent
        o.location = pos
        return o

    cam = s.camera = node('Portrait', bpy.data.cameras.new('Portrait'))
    cam.data.lens = 44
    cam.data.clip_start = 0.035
    cam.rotation_mode = 'QUATERNION'

    def paint(name, hexval, lit=False):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        co = (*Color(tuple(c / 255 for c in bytes.fromhex(hexval))).from_srgb_to_scene_linear(), 1)
        m.diffuse_color = co
        n = m.node_tree.nodes
        n.clear()
        surf = n.new('ShaderNodeBsdfDiffuse' if lit else 'ShaderNodeEmission')
        surf.inputs[0].default_value = co
        m.node_tree.links.new(surf.outputs[0], n.new('ShaderNodeOutputMaterial').inputs[0])
        return m

    ink = paint('Graphite', '0A1020')
    paper = paint('Paper', 'FFFCEF')
    volt = paint('Lime', 'DEFF38')
    mint = paint('Aqua', '6AF9DA')
    orange = paint('Mango', 'FF8155')
    rose = paint('Coral', 'F45350')
    blue = paint('Cobalt', '3664F9')
    mesh = paint('Net', '142137', True)
    wall = paint('Arena', '263D58', True)
    border = paint('Wall trim', '16263F', True)
    line = paint('Chalk', 'E4FAFF', True)
    outside = paint('Apron', '294763', True)
    court = paint('Deep end', '356DB1', True)
    zone = paint('Kitchen', '259A9E', True)
    gun = paint('Steel', '485B85', True)

    def geom(name, verts, faces, m, par=None, pos=(0, 0, 0), bevel=0):
        data = bpy.data.meshes.new(name)
        data.from_pydata(verts, [], faces)
        data.materials.append(m)
        o = node(name, data, par, pos)
        if bevel:
            mod = o.modifiers.new('Radius', 'BEVEL')
            mod.width = bevel
            mod.segments = 3
        return o

    def box(name, pos, dim, m, par=None, b=0):
        a, d, h = [v * 0.5 for v in dim]
        return geom(
            name,
            [(x, y, z) for z in (-h, h) for x, y in [(-a, -d), (a, -d), (a, d), (-a, d)]],
            [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
            m,
            par,
            pos,
            b,
        )

    def orb(name, pos, rad, m, par=None):
        import bmesh

        data = bpy.data.meshes.new(name)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=18, radius=1)
        bm.to_mesh(data)
        bm.free()
        data.materials.append(m)
        for f0 in data.polygons:
            f0.use_smooth = True
        o = node(name, data, par, pos)
        o.scale = rad if isinstance(rad, tuple) else (rad,) * 3
        return o

    def letters(txt, pos, size, mat, parent=None):
        a = bpy.data.curves.new(txt, 'FONT')
        a.body = txt
        a.size = size
        a.align_x = 'CENTER'
        a.align_y = 'CENTER'
        a.materials.append(mat)
        o = node(txt, a, parent, pos)
        o.rotation_euler.x = pi / 2
        return o

    for loc, power, c, diam in [
        ((-2, -2, 7), 925, (0.87, 0.94, 1), 4),
        ((3, 4, 6), 640, (0.68, 0.83, 1), 3),
        ((3, -5, 5), 520, (1, 0.78, 0.6), 2.6),
    ]:
        light = bpy.data.lights.new('Softbox', 'AREA')
        light.energy = power
        light.shape = 'DISK'
        light.size = diam
        light.color = c
        o = node('Overhead', light, None, loc)
        o.rotation_euler = (-V(loc)).to_track_quat('-Z', 'Y').to_euler()
    box('Apron', (2, 0, -0.061), (21, 26, 0.1), outside)
    box('Court', (3.048, 0, -0.028), (6.096, 13.412, 0.05), court)
    box('Kitchen', (3.048, 0, -0.011), (6.096, 4.268, 0.022), zone)
    for a in (-1, 1):
        box('Kitchen line', (3.048, a * 2.109, 0.001), (6.096, 0.051, 0.002), line)
        box('Baseline', (3.048, a * 6.68, 0.001), (6.096, 0.05, 0.002), line)
        box('Centerline', (3.048, a * 4.42, 0.001), (0.051, 4.57, 0.002), line)
    for x in (0.025, 6.071):
        box('Sideline', (x, 0, 0.002), (0.051, 13.41, 0.003), line)
    for xx, yy, rz in [(2, 10, 0), (-6, 0, pi / 2), (2, -10, pi), (10, 0, -pi / 2)]:
        a = node('Bleachers', pos=(xx, yy, 0))
        a.rotation_euler.z = rz
        box('Wall', (0, 0.18, 4), (22, 0.25, 10), border, a)
        for j in range(-5, 6):
            box('Panel', (j * 2, 0, 2.9), (1.981, 0.1, 5.8), wall, a, 0.027)
            box('Uplight', (j * 2, -0.07, 3.4), (1.6, 0.04, 0.036), paper, a)
            box('Kickboard', (j * 2, -0.06, 0.42), (1.97, 0.12, 0.84), border, a, 0.035)
            for k in range(2):
                box(
                    'Speed stripe', (j * 2 - 0.85 + 0.14 * k, -0.061, 2.1), (0.088, 0.01, 0.34), gun, a
                ).rotation_euler.y = 0.45
        box('Trim', (0, -0.13, 0.86), (21, 0.06, 0.025), mint, a)
        for x in (-4, 1, 6):
            letters('P A D D L E    I Q', (x, -0.065, 1.47), 0.16, line, a)
    for x in (-0.305, 6.401):
        box('Post', (x, 0, 0.474), (0.074, 0.074, 0.948), mesh, None, 0.011)
        box('Top cap', (x, 0, 0.94), (0.078, 0.078, 0.024), gun, None, 0.008)
        box('Anchor', (x, 0, 0.028), (0.174, 0.18, 0.056), mesh, None, 0.018)

    v = []
    faces = []

    def quad(a, b, c, d):
        k = len(v)
        faces.append((k, k + 1, k + 2, k + 3))
        v.extend((a, b, c, d))

    for i in range(153):
        x = -0.27 + i * 6.636 / 152
        h = netheight(x)
        quad((x, 0, 0.03), (x + 0.003, 0, 0.03), (x + 0.003, 0, h), (x, 0, h))
    for i in range(20):
        for k in range(12):
            x = -0.27 + 6.636 * k / 12
            xx = x + 6.636 / 12
            z = 0.03 + i * 0.041
            quad((x, 0, z), (xx, 0, z), (xx, 0, z + 0.003), (x, 0, z + 0.003))
    geom('Woven net', v, faces, mesh)
    for k in range(24):
        x = -0.27 + (k + 0.5) * 6.636 / 24
        box('Tape', (x, 0, netheight(x) - 0.023), (0.278, 0.022, 0.047), line).rotation_euler.y = (
            -0.1 * (x - 3.048) / 3.35**2
        )
    box('Binding', (3.048, 0, 0.036), (6.64, 0.009, 0.022), mesh)
    ball = node('Pickleball')
    ball.rotation_mode = 'QUATERNION'
    orb('Shell', (0, 0, 0), RADIUS, volt, ball)
    for k in range(40):
        z = 1 - (2 * k + 1) / 40
        u = V((sqrt(1 - z * z) * cos(k * 2.4), sqrt(1 - z * z) * sin(k * 2.4), z))
        hole = orb('Port', u * (RADIUS - 0.0006), (0.006, 0.006, 0.001), ink, ball)
        hole.rotation_euler = u.to_track_quat('Z', 'Y').to_euler()

    def paddle(p, base, accent):
        handle = node('Paddle', None, p['Grip.L'])
        box('Grip', (0, 0, 0.015), (0.04, 0.036, 0.204), ink, handle, 0.012)
        for z in [-0.075, -0.065, 0.082, 0.092]:
            box('Tape', (0, 0, z), (0.041, 0.037, 0.005), accent, handle, 0.002)
        for layer, m in enumerate((ink, base)):
            w = 0.124 - 0.009 * layer
            h = 0.318 - 0.008 * layer
            d = 0.013 + 0.001 * layer
            ring = [
                (-w, 0.167),
                (-0.033, 0.094),
                (0.033, 0.094),
                (w, 0.167),
                (w, h),
                (0.095, h + 0.038),
                (-0.095, h + 0.038),
                (-w, h),
            ]
            geom(
                'Blade',
                [(x, y, z) for y in (-d, d) for x, z in ring],
                [tuple(range(8)), tuple(reversed(range(8, 16)))]
                + [(i, i + 8, (i + 1) % 8 + 8, (i + 1) % 8) for i in range(8)],
                m,
                handle,
                bevel=0.009,
            )
        for j in range(2):
            box(
                'Slash', (0, 0, 0.207 + j * 0.042), (0.236, 0.029, 0.018), accent, handle
            ).rotation_euler.y = -0.32
        return handle

    def expression(p, angry):
        sw = p['Head | swivel']
        stand = sw.matrix_world.copy()
        sw.constraints['Copy Rotation'].mute = True
        sw.rotation_mode = 'QUATERNION'
        s.view_layers[0].update()
        sw.matrix_world = stand
        s.view_layers[0].update()
        neutral = sw.rotation_quaternion.copy()
        for o in sw.children:
            if o.name.startswith(('Look up', 'Catchlight', 'Brow', 'Cheek', 'Smile', 'Dimple')):
                o.hide_render = True
        mount = node('Face', None, sw)
        mount.rotation_mode = 'QUATERNION'
        mount.rotation_quaternion = sw.matrix_world.to_quaternion().inverted()
        if not angry:
            old = bpy.data.materials['Ink | tangerine']
            for ob in sw.children:
                if not ob.data or not hasattr(ob.data, 'materials'):
                    continue
                for k, m in enumerate(ob.data.materials):
                    if m == old:
                        ob.data.materials[k] = volt

        for side in (-1, 1):
            eye = node('Eye', None, mount, (side * 0.058, -0.174, -0.018))
            orb('Pupil', (0, 0, 0), (0.019, 0.011, 0.028), ink, eye)
            orb('Glint', (-0.005, -0.010, 0.01), 0.006, paper, eye)
            brow = orb('Brow', (side * 0.061, -0.175, 0.018), (0.034, 0.005, 0.007), ink, mount)
            brow.rotation_euler.z = side * 0.33
            orb(
                'Blush', (side * 0.092, -0.149, -0.052), (0.02, 0.007, 0.009), orange, mount
            ).rotation_euler.z = side * 0.51
        orb('Mouth', (0, -0.172, -0.06), (0.025, 0.009, 0.006), ink, mount)
        return sw, neutral

    def player(position, heading=0, *, rival=False):
        pip = add_pip(s, 'pickleball', shirt='#FF764D' if rival else '#427BFF')
        bat = paddle(pip, rose if rival else blue, paper if rival else volt)
        return Player(pip, bat, position, heading, expression(pip, rival))

    return cam, ball, player


if __name__ == '__main__':
    # A serve and receiving split step. Run in background Blender, not over an open take.
    import json
    from pickleball import Shot, check_take

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    camera, ball, player = court()
    server = player((1.5, 7.2, 0))
    receiver = player((4.4, -7.1, 0), pi, rival=True)
    serve = Shot(server, 'serve', (3.25, -19, 3.7), (52, 0, 0))
    camera.location = (4.1, 5.25, 1.45)
    camera.rotation_quaternion = (V((1.66, 7, .92)) - camera.location).to_track_quat('-Z', 'Y')
    tracks = []
    fps = scene.render.fps
    for tick in range(-round(.7 * fps), fps + 1):
        frame = len(tracks) + 1
        t = tick / fps
        motion = serve.sample(ball, t, frame)
        name, pose = receiver.move((-.32, 0), t, frame, watch=ball.location)
        motion['players'][name] = pose
        tracks.append({'frame': frame, 'motion': motion})

    scene.frame_end = len(tracks)
    check_take(scene, tracks)
    landing = next(p for (p, v, *_), (_, after, *_) in pairwise(serve.outgoing.steps[1])
                   if v.z < 0 < after.z)
    assert 3.048 < landing.x < 6.096 and -6.706 < landing.y < -2.134, landing
    print(f'Checked {len(tracks)} frames, first bounce at {landing}')
    if '--' in sys.argv:
        out = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
        out.mkdir(parents=True, exist_ok=False)
        (out / 'tracks.json').write_text(json.dumps(tracks))
        scene.frame_set(1)
        bpy.ops.wm.save_as_mainfile(filepath=str(out / 'serve.blend'), compress=True)
