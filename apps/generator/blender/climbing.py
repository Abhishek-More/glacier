"""Pip motion in metres and physical seconds. Retime by sampling, never by changing gravity."""
from math import cos, degrees, exp, pi, sin, sqrt

import bpy
from mathutils import Matrix, Quaternion, Vector

from character import check_reach

X, Y, Z = (Vector(axis) for axis in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
GRAVITY = 9.81
HANDS = ('Grip.L', 'Grip.R')
FEET = ('Pivot.L', 'Pivot.R')


def ease(u):
    u = max(0, min(1, u))
    return u * u * (3 - 2 * u)


def center(objects):
    """Approximate whole-body COM from the evaluated skeleton, not the pelvis control."""
    rig = objects['Climber | rig']
    bones = rig.pose.bones
    point = bones['pelvis'].head.lerp(bones['neck'].head, .5) * .50
    point += bones['head'].head.lerp(bones['head'].tail, .5) * .08
    for side in 'LR':
        for name, mass in (('thigh', .10), ('calf', .045), ('foot', .015),
                           ('upperarm', .028), ('lowerarm', .016), ('hand', .006)):
            bone = bones[f'{name}_{side}']
            point += bone.head.lerp(bone.tail, .44) * mass
    return rig.matrix_world @ point


def knees(objects):
    bones = objects['Climber | rig'].pose.bones
    return [degrees((-bones['thigh_' + k].vector).angle(bones['calf_' + k].vector)) for k in 'LR']


def ballistic(origin, velocity, t):
    return origin + velocity * t - Z * (.5 * GRAVITY * t * t)


def check_pose(objects, frame, motion):
    """Check evaluated bones and world-space contacts again after opening a baked take."""
    check_reach(objects, frame)
    if not motion:
        raise ValueError(f'Frame {frame}: declare planted contacts or a flight trajectory')
    if 'flight' in motion:
        origin, velocity, t = motion['flight']
        expected = ballistic(Vector(origin), Vector(velocity), t)
        if (center(objects) - expected).length > .001:
            raise ValueError(f'Frame {frame}: airborne center of mass left the ballistic arc')
        return
    for name, anchor in motion.items():
        if name not in HANDS + FEET or (objects[name].matrix_world.translation - Vector(anchor)).length > .001:
            raise ValueError(f'Frame {frame}: slipped contact {name}')


class Climber:
    """Key a neutral Pip in Move climber space. A support stays fixed until moved to free."""
    def __init__(self, objects):
        self.objects = objects
        self.root = objects['Move climber']
        self.base = self.root.location.copy()
        self.basis = self.root.matrix_world.copy()
        self.bones = bones = objects['Climber | rig'].pose.bones
        # Remove the Hip Turn example's pelvic twist and one-sided shoulder shrug.
        objects['Pelvis anchor'].matrix_basis = Matrix.Translation((0, 0, -.99)) @ bones['pelvis'].bone.matrix_local
        for name in ('spine01', 'spine02', 'spine03', 'clavicle_L', 'clavicle_R', 'head'):
            bones[name].rotation_quaternion = Quaternion()
        self.flat = [bones['foot_' + k].bone.matrix_local.to_quaternion() @
                     objects['Toe edge.' + k].matrix_basis.to_quaternion().inverted() for k in 'LR']

    def pose(self, hips, contacts, free, *, lean=0, twist=0, gaze=.25, pitch=(0, 0), yaw=.6, spread=.5):
        """Set controls before bake(). Shoe rotations pivot around the planted rubber."""
        self.root.location = self.base
        obj = self.objects
        obj['Hips'].location = hips
        obj['Hips'].rotation_quaternion = Quaternion(Z, twist) @ Quaternion(X, lean)
        self.bones['neck'].rotation_quaternion = Quaternion(X, -gaze)
        self.motion = {name: list(self.basis @ point) for name, point in contacts.items()}
        for i, side in enumerate('LR'):
            sign = 1 - 2 * i
            for name in (HANDS[i], FEET[i]):
                obj[name].location = contacts[name] if name in contacts else free[name]
            obj[FEET[i]].rotation_quaternion = Quaternion(Z, sign * yaw) @ Quaternion(X, pitch[i]) @ self.flat[i]
            obj['Knee guide.' + side].location = hips + Vector((sign * spread, -.42, -.36))
            obj['Elbow guide.' + side].location = hips + Vector((sign * .66, .19, .33))
        bpy.context.view_layer.update()

    def transfer(self, start, finish, contacts, limb, target, u, **stance):
        """Weight the other supports first, clear the wall, then settle onto the new hold."""
        shift = ease(u / .6)
        move = ease((u - .3) / .56)
        hips = start.lerp(finish, shift)
        hips.z -= .028 * sin(pi * ease((u - .76) / .24))
        locked = contacts.copy()
        old = locked.pop(limb)
        point = old.lerp(target, move) + Y * (.11 * sin(pi * move))
        if move == 0 or move == 1:
            locked[limb] = old if move == 0 else target
        self.pose(hips, locked, {limb: point}, **stance)

    def fly(self, origin, velocity, t):
        # Reaching and leg swing move the pelvis relative to COM. Translate the entire
        # pose by the residual in the root parent's space, including on overhangs.
        delta = ballistic(origin, velocity, t) - center(self.objects)
        self.root.location += self.root.matrix_local.to_3x3() @ (self.basis.to_3x3().inverted() @ delta)
        self.motion = {'flight': [list(origin), list(velocity), t]}
        bpy.context.view_layer.update()

    def bake(self, frame):
        check_pose(self.objects, frame, self.motion)
        for name in ('Move climber', 'Hips', *HANDS, *FEET, 'Knee guide.L', 'Knee guide.R',
                     'Elbow guide.L', 'Elbow guide.R'):
            self.objects[name].keyframe_insert(data_path='location', frame=frame)
        for obj in (self.objects['Hips'], self.bones['neck'], *(self.objects[k] for k in FEET)):
            obj.keyframe_insert(data_path='rotation_quaternion', frame=frame)
        return self.motion


class Dyno:
    """Two-hand vertical dyno. t=0 is last hand release; both toes push off just before it."""
    lift = -.032
    load = -.32
    catch = .23

    def __init__(self, climber, start, target, *, miss=0):
        self.climber, self.start, self.target, self.miss = climber, start, target, miss
        self.base = (start[FEET[0]] + start[FEET[1]]) / 2
        self._pose(self.lift)
        check_reach(climber.objects, 'toe-off')
        angles = knees(climber.objects)
        if min(angles) < 145 or max(angles) < 155:
            raise ValueError(f'Dyno needs leg extension before toe-off: {angles}')
        self._pose(0)
        check_reach(climber.objects, 'release')
        self.origin = center(climber.objects)
        self._pose(self.catch)
        check_reach(climber.objects, 'catch')
        self.velocity = (center(climber.objects) - self.origin) / self.catch + Z * (.5 * GRAVITY * self.catch)
        if self.velocity.z <= GRAVITY * self.catch:
            raise ValueError('Catch before the apex: adjust the target or flight time')

    def _pose(self, t):
        # Compression, then an accelerating push. The ankles extend late, not at the dip.
        load = ease((t - self.load + .42) / .42)
        u = max(0, min(1, (t - self.load) / (self.lift - self.load)))
        drive = u * u
        toe = ease((u - .59) / .41)
        air = ease((t - self.lift) / (self.catch - self.lift))
        release = ease(t / self.catch)
        after = max(0, t - self.catch)
        launch = self.base + Vector((0, .35 if self.miss else .297, 1.052 if self.miss else 1.076))
        low = self.base + Vector((.028, .51, .535))
        hips = (self.base + Vector((-.018, .345, .795))).lerp(low, load).lerp(launch, drive)
        if self.miss:
            hips.y -= .205 * (drive - u ** 6)
        lean = .14 + .19 * load - (.15 if self.miss else .29) * drive
        if t > self.lift:
            end = self.target + Vector((.014, .185 + self.miss, -1.11))
            hips = launch.lerp(end, min(1, (t - self.lift) / (self.catch - self.lift)))
            hips.z += .045 * sin(pi * (t - self.lift) / (self.catch - self.lift)) if t < self.catch else 0
            lean *= 1 - air
        # Soft elbows take up the last bit of rise. Hips settle under locked hands;
        # the feet keep going, then return on a damped pendulum with unequal phases.
        swing = 0
        if not self.miss and after:
            swing = sin(sqrt(GRAVITY / .78) * after) * exp(-2.05 * after)
            hips.y += .083 * swing
            hips.z += .078 * sin(10 * after) * exp(-5 * after) - .008 * ease(after / .42)
        contacts, free = {}, {}
        pitches = []
        for i, sign in enumerate((1, -1)):
            hand, foot = HANDS[i], FEET[i]
            grip = self.target + X * (.146 * sign)
            if t <= 0:
                contacts[hand] = self.start[hand]
            elif after or t == self.catch:
                if not self.miss:
                    contacts[hand] = grip
                else:
                    free[hand] = grip + Y * self.miss + Vector((sign * .28, .17, -.42)) * ease(after / .32)
            else:
                reach = ease((t / self.catch) ** (1 + i * .12))
                free[hand] = self.start[hand].lerp(grip, reach) + Vector((sign * .065, .125, 0)) * sin(pi * reach)
                free[hand].y += self.miss * t / self.catch
            trail = sin(5.1 * after) * exp(-2.4 * after) if not self.miss else 0
            pitch = .12 - .11 * load + .84 * toe + .22 * air - .44 * trail - .36 * ease(after / .95)
            pitches.append(pitch)
            if t <= self.lift:
                contacts[foot] = self.start[foot]
                continue
            offset = self.start[foot] - launch
            hang = Vector((sign * (.147 + .032 * i), .108 + .063 * i, -1.104 + .012 * i))
            hang.z -= .017 * sin(pi * air)
            hang.y += (.74 - .22 * i) * trail + .12 * swing
            hang.z += (.88 - .24 * i) * trail ** 2 + .21 * max(0, trail) + .04 * ease(after / .8)
            hang.x += .135 * swing + sign * .09 * trail
            if self.miss:
                hang.y -= .31 * air
                hang.z += .22 * ease(after / .32)
                hang.x += sign * .17 * ease(after / .32)
            free[foot] = hips + offset.lerp(hang, air)
        self.climber.pose(hips, contacts, free, lean=lean, twist=.09 * (load - drive) + .13 * swing,
                          pitch=pitches, yaw=.78 - .45 * toe - .17 * air, spread=.68 - .41 * air,
                          gaze=.36 - .28 * release - .19 * ease(after / .6))

    def sample(self, t, frame):
        self._pose(t)
        if t > 0 and (self.miss or t < self.catch):
            self.climber.fly(self.origin, self.velocity, t)
        return self.climber.bake(frame)
