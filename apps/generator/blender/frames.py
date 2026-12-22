"""Lossless frames for baked Pip shots. Run in Blender with the take's .blend open to refresh its cache."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory


def render_poses():
    import bpy

    scene = bpy.context.scene
    blend = Path(bpy.data.filepath)
    out = blend.parent
    tracks = json.loads((out / 'tracks.json').read_text())
    ids = sorted({row['frame'] for row in tracks})
    if not ids or ids[0] < scene.frame_start or ids[-1] > scene.frame_end:
        raise ValueError('Tracking data does not match the animation range')
    if scene.render.use_motion_blur or bpy.data.is_dirty:
        raise ValueError('Save the baked scene with motion blur off before rendering isolated poses')

    if 'pickleball' in scene or 'Wall angle' in scene.objects:
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parent))

    if 'pickleball' in scene:
        from pickleball import check_take
        check_take(scene, tracks)

    if 'Wall angle' in scene.objects and 'Pip | kit' in scene.objects:
        from climbing import check_pose

        # Check the actual saved poses before cache reuse or destructive retiming.
        previous = {}
        last_cut = None
        seen = set()
        for row in tracks:
            frame = row['frame']
            if frame in seen:
                continue
            seen.add(frame)
            scene.frame_set(frame)
            if row.get('cut') != last_cut:
                previous = {}
                last_cut = row.get('cut')
            motion = row.get('motion')
            check_pose(scene.objects, frame, motion)
            for name, point in motion.items():
                if name != 'flight' and name in previous and previous[name] != point:
                    raise ValueError(f'Frame {frame}: release {name} before changing holds')
            previous = motion

    cache = out / 'frames'
    cache.mkdir(exist_ok=True)
    files = [cache / f'shot_{i:04}.png' for i in ids]
    stamp = cache / 'source.sha256'
    with blend.open('rb') as source:
        digest = hashlib.file_digest(source, 'sha256')
    digest.update(str((bpy.app.version, ids)).encode())
    if stamp.exists() and stamp.read_text() == digest.hexdigest() and all(f.is_file() for f in files):
        print(f'Reusing {len(ids)} clean frames')
        return

    # EEVEE rebuilds its render state on every render() call. Pack the exact sampled
    # transforms into one contiguous pass in memory only. Never save the retimed scene.
    for action in bpy.data.actions:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for curve in bag.fcurves:
                        if curve.modifiers or curve.sampled_points:
                            raise ValueError(f'Expected baked keyframes: {action.name}')
                        coords = [(j, curve.evaluate(i)) for j, i in enumerate(ids, 1)]
                        points = curve.keyframe_points
                        points.clear()
                        points.add(len(ids))
                        for point, xy in zip(points, coords):
                            point.co = xy
                            point.interpolation = 'LINEAR'
                        curve.update()
    scene.frame_start, scene.frame_end, scene.frame_step = 1, len(ids), 1
    scene.render.image_settings.file_format = 'PNG'
    with TemporaryDirectory(dir=cache) as tmp:
        scene.render.filepath = str(Path(tmp) / 'pose_')
        bpy.ops.render.render(animation=True)
        stamp.unlink(missing_ok=True)
        for j, dest in enumerate(files, 1):
            Path(scene.render.frame_path(frame=j)).replace(dest)
        stamp.write_text(digest.hexdigest())


def write_frames(pipe, draw, count):
    # Pillow's resampling releases the GIL. Bound the queue to 16 RGB frames (~95 MiB)
    # instead of letting Executor.map retain the whole movie while VideoToolbox encodes.
    def rgb(i):
        return draw(i).tobytes()

    with ThreadPoolExecutor(max_workers=8) as pool:
        for first in range(0, count, 16):
            for pixels in pool.map(rgb, range(first, min(first + 16, count))):
                pipe.write(pixels)


if __name__ == '__main__':
    render_poses()
