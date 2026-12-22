"""Paddle IQ. Court metres, physical seconds, radians. Retime shots by sampling the same clock."""
from math import atan2, hypot, isfinite, pi, sin

import bpy
from mathutils import Quaternion as Q, Vector as V

from character import check_reach
from climbing import GRAVITY, X, Y, Z, ease

RADIUS = .037
# Centre of the ball tangent to the front of the Paddle IQ blade, in handle space.
CONTACT = V((0, -.014 - RADIUS, .235))
DT = 1 / 240


def netheight(x):
    return .864 + .05 * ((x - 3.048) / 3.35) ** 2


def _air(p, v, spin, dt):
    # Midpoint integration. Approximate outdoor ball: 26 g, Cd ~.55. Spin is rad/s.
    def acceleration(u):
        return -GRAVITY * Z - .055 * u.length * u + .0016 * spin.cross(u)

    mid = v + acceleration(v) * (.5 * dt)
    return p + mid * dt, v + acceleration(mid) * dt


def _step(state, dt):
    p, v, spin, rotation = state
    end, speed = _air(p, v, spin, dt)
    if p.y * end.y <= 0 and p.y != end.y:
        crossing = p.lerp(end, p.y / (p.y - end.y))
        if abs(crossing.x - 3.048) <= 3.353 + RADIUS and crossing.z < netheight(crossing.x) + RADIUS:
            raise ValueError('Ball intersects the net')
    if end.z >= RADIUS - 1e-7:
        if spin.length_squared:
            rotation = Q(spin, spin.length * dt) @ rotation
        return end, speed, spin, rotation
    if dt < 0:
        raise ValueError('Start the incoming flight before its bounce instead of reversing a collision')
    # Split at impact, not at the nearest video frame. A hollow sphere has I = 2mr²/3.
    hit = dt * max(0, (p.z - RADIUS) / (p.z - end.z))
    point, speed = _air(p, v, spin, hit)
    point.z = RADIUS
    slip = V((speed.x, speed.y, 0)) + spin.cross(-RADIUS * Z)
    impulse = -slip * min(.4, .25 * 1.64 * abs(speed.z) / max(slip.length, 1e-8))
    speed += impulse
    speed.z *= -.64
    if spin.length_squared:
        rotation = Q(spin, spin.length * hit) @ rotation
    spin = spin - (1.5 / RADIUS) * Z.cross(impulse)
    if speed.z < .05:
        raise ValueError('Flight has settled; end the shot or start a roll')
    return _step((point, speed, spin, rotation), dt - hit)


class Flight:
    """One uninterrupted ball path. Cache fixed steps so cuts, reverse and slow motion agree."""
    def __init__(self, origin, velocity, spin=(0, 0, 0), rotation=(1, 0, 0, 0)):
        p, v, w = V(origin), V(velocity), V(spin)
        if not all(map(isfinite, (*p, *v, *w))) or p.z < RADIUS - 1e-6:
            raise ValueError('Invalid ball launch')
        self.launch = [list(p), list(v), list(w), list(rotation)]
        initial = (p, v, w, Q(rotation))
        self.steps = {1: [initial], -1: [initial]}

    def at(self, seconds):
        sign = -1 if seconds < 0 else 1
        states = self.steps[sign]
        index = int(abs(seconds) / DT)
        while len(states) <= index:
            states.append(_step(states[-1], sign * DT))
        rest = seconds - sign * index * DT
        return _step(states[index], rest) if rest else states[index]

    def bake(self, ball, seconds, frame):
        position, _, _, rotation = self.at(seconds)
        _key(ball, frame, position, rotation)
        return [ball.name, self.launch, seconds]


def _key(obj, frame, position=None, rotation=None):
    if position is not None:
        obj.location = position
        obj.keyframe_insert(data_path='location', frame=frame)
    if rotation is not None:
        obj.rotation_quaternion = rotation
        obj.keyframe_insert(data_path='rotation_quaternion', frame=frame)


# Grip at impact, blade roll, open face, swing half-time, turn, lift, forward reach.
# The left hand (+X) holds the paddle. Local forward is -Y.
_STROKES = {
    'serve':    ((.32, -.43, .87), 2.24, .19, .17, 1.17, .41, .34),
    'drive':    ((.40, -.43, .92), 1.73, .04, .14, 1.08, .26, .36),
    'drop':     ((.35, -.43, .81), 2.05, .34, .21, .53, .19, .23),
    'dink':     ((.32, -.47, .76), 2.34, .46, .24, .32, .14, .135),
    'volley':   ((.22, -.55, 1.17), .86, .08, .095, .26, .05, .12),
    'overhead': ((.26, -.27, 1.69), .22, -.31, .14, 1.00, -.39, .33),
}
_READY = V((.17, -.38, 1.05))
_OFF = V((-.18, -.34, 1.06))
_FEET = (V((.27, 0, 0)), V((-.27, 0, 0)))


def _swing(kind, t, pace=1):
    target, roll, face, half, turn, lift, reach = _STROKES[kind]
    load = ease((t + half + .43) / .43)
    recover = ease((t - half) / .46)
    active = load * (1 - recover)
    # One continuous swing, fastest at the ball. Never ease to a stop at impact.
    u = 2 * ease((t / half + 1) / 2) - 1
    # Change speed through impact without moving either end of the swing.
    u *= pace / (1 + (pace - 1) * abs(u))
    grip = V(target) + V((-.14 * turn, -reach, lift)) * u
    grip.y += .24 * turn * u * u
    if kind == 'overhead':
        grip.z -= .53 * u * u
        grip.y -= .13 * u * u
    else:
        grip.z += .17 * turn * u * u
    grip = _READY.lerp(grip, active)
    # Blend angles before composing to avoid a wrap at the bottom of the backswing.
    rotation = Q(Z, -.72 * turn * u * active) @ Q(X, active * (-face + (.85 * u if kind == 'overhead' else 0)))
    rotation @= Q(Y, .55 + active * (roll - .55 - (.98 if kind == 'serve' else .65) * turn * u))
    return grip, rotation


class Player:
    """Independent Pip rig and paddle. Place the ready stance on the court, then sample poses."""
    def __init__(self, objects, paddle, position, heading, head):
        self.objects, self.paddle, self.head = objects, paddle, head
        bones = objects['Climber | rig'].pose.bones
        self.arm = bones['upperarm_L'].length + bones['lowerarm_L'].length - .005
        self.spine = bones['spine03']
        self.axis = self.spine.bone.matrix_local.to_quaternion().inverted() @ Z
        self.origin, self.facing = V(position), Q(Z, heading)
        self.toss = self.flight('serve', (1.9, -.6, -2.8))
        self.release = self.facing.inverted() @ (self.toss.at(-.21)[0] - self.origin) - Z * .093
        paddle.rotation_mode = 'QUATERNION'
        scene = bpy.context.scene
        if 'pickleball' not in scene:
            scene['pickleball'] = {}
        names = ['Climber | rig', 'Toe edge.L', 'Toe edge.R', 'Wrist.L', 'Wrist.R', 'Pivot.L', 'Pivot.R']
        scene['pickleball'][paddle.name] = {name: objects[name].name for name in names}

    def contact(self, kind):
        grip, rotation = _swing(kind, 0)
        return self.origin + self.facing @ (grip + rotation @ CONTACT)

    def flight(self, kind, velocity, spin=(0, 0, 0), rotation=(1, 0, 0, 0)):
        """Incoming or outgoing path at the sweet spot. Velocity and spin in player space."""
        return Flight(self.contact(kind), self.facing @ V(velocity), self.facing @ V(spin), rotation)

    def stroke(self, kind, t, frame, *, watch=None, pace=1):
        _, _, _, half, turn, _, _ = _STROKES[kind]
        load = ease((t + half + .43) / .43)
        recover = ease((t - half) / .46)
        active = load * (1 - recover)
        drive = ease((t + half * 1.45) / (2 * half))
        shoulders = ease((t + half * 1.18) / (2 * half))
        low = kind in ('drop', 'dink')
        bend = .13 if low else .055 if kind == 'volley' else .115
        height = .82 + active * (-bend + drive * (.04 if low else bend + .035))
        shift = active * turn * (.075 - .14 * drive)
        hips = V((shift, shift * .86, height))
        twist = turn * active * (.55 - 1.12 * drive)
        lean = .16 + active * (.15 if low else .025)
        if kind == 'overhead':
            lean += active * (-.28 + .46 * drive)
        grip, rotation = _swing(kind, t, pace)
        free = _OFF.lerp(V((-.36, -.25, 1.19 + .3 * (kind == 'overhead'))), active)
        if kind == 'serve':
            # Release the ball from the free hand, then clear the arc before impact.
            free = free.lerp(self.release, load * (1 - ease((t + .21) / .19)))
        feet = [v.copy() for v in _FEET]
        if kind in ('serve', 'drive', 'overhead'):
            for i, sign in enumerate((1, -1)):
                step = ease((t + half + .43 - i * .16) / .16)
                back = ease((t - half - i * .17) / .17)
                feet[i].y += sign * .12 * (step - back)
                feet[i].z = .05 * (sin(pi * step) + sin(pi * back))
        return self._bake(frame, feet, hips, twist, lean, grip, rotation, free,
                          turn * active * (.24 - .52 * shoulders), kind, t, watch)

    def move(self, delta, t, frame, *, dodge=False, watch=None):
        """Split at t=0, push off, lead, gather, recover. Repeat for longer court distances."""
        dx, dy = delta
        distance = hypot(dx, dy)
        if distance > .66:
            raise ValueError('Chain shuffles longer than 66 cm')
        direction = V((dx, dy, 0))
        lead = 0 if dx >= 0 else 1
        duration = .16 + distance * .23
        # Time zero is opponent contact. Land the split before committing to a direction.
        react = t - .14
        push = ease(react / (duration * 2))
        bend = ease((t - .05) / .1) * (1 - ease((react - duration * 1.65) / .23))
        load = ease((t + .28) / .14) * (1 - ease((t + .14) / .05))
        hop = max(0, 1 - ((t + .02) / .07) ** 2)
        feet = []
        for i, start in enumerate(_FEET):
            step = ease(react / duration - (i != lead))
            height = .024 * hop + min(.075, distance * .3) * sin(pi * step)
            feet.append(start + direction * step + Z * height)
        hips = direction * push + Z * (.82 + .024 * hop - .105 * bend - .065 * load)
        avoid = bend * ease(react / duration) if dodge else 0
        side = 1 if lead == 0 else -1
        grip = _READY + V((.19 * side, .13, .16)) * avoid
        free = _OFF + V((-.13, .09, .18)) * avoid
        return self._bake(frame, feet, hips, -.6 * side * avoid, .16 + .08 * bend,
                          hips + grip - .82 * Z, Q(Y, .55 - .5 * avoid), hips + free - .82 * Z,
                          -.26 * side * avoid, 'dodge' if dodge else 'shuffle', t, watch)

    def _bake(self, frame, feet, hips, twist, lean, grip, rotation, free, shoulder, kind, t, watch):
        obj = self.objects
        _key(obj['Move climber'], frame, self.origin, self.facing)
        _key(obj['Hips'], frame, hips, Q(Z, twist) @ Q(X, lean))
        _key(self.spine, frame, rotation=Q(self.axis, shoulder))
        bpy.context.view_layer.update()
        bones = obj['Climber | rig'].pose.bones
        for side, goal in (('L', grip), ('R', free)):
            # Limit the windup and finish to Pip's actual arm span. Never move the ball to fake a hit.
            offset = obj['Wrist.' + side].location
            reach = goal + offset - bones['upperarm_' + side].head
            if reach.length > self.arm:
                goal = goal + reach * (self.arm / reach.length - 1)
            _key(obj['Grip.' + side], frame, goal)
        _key(self.paddle, frame, rotation=rotation)
        swivel, neutral = self.head
        yaw = pitch = 0
        if watch is not None:
            look = self.facing.inverted() @ (V(watch) - self.origin) - bones['head'].head
            yaw = max(-.65, min(.65, atan2(look.x, max(.2, -look.y))))
            pitch = max(-.48, min(.52, atan2(-look.z, hypot(look.x, look.y))))
        _key(swivel, frame, rotation=Q(Z, yaw) @ Q(X, pitch) @ neutral)
        plants = {}
        for side, foot, sign in zip('LR', feet, (1, -1)):
            pivot = 'Pivot.' + side
            _key(obj[pivot], frame, foot, Q(Z, .16 * sign))
            _key(obj['Knee guide.' + side], frame, hips + V((sign * .39, -.65, -.38)))
            _key(obj['Elbow guide.' + side], frame, hips + V((sign * .62, .22, .21)))
            if foot.z < .0001:
                plants[pivot] = list(self.origin + self.facing @ foot)
        return self.paddle.name, [kind, t, plants]


class Shot:
    """Connect a stroke to two physical paths. Reuse the outgoing Flight to play the next shot."""
    def __init__(self, player, kind, velocity, spin=(0, 0, 0), *, incoming=None, arrival=0):
        self.player, self.kind = player, kind
        self.incoming = player.toss if kind == 'serve' else incoming
        self.arrival = arrival
        if self.incoming is None:
            raise ValueError('Supply an incoming flight')
        position, speed, _, rotation = self.incoming.at(arrival)
        self.outgoing = player.flight(kind, velocity, spin, rotation)
        if (position - player.contact(kind)).length > .001:
            raise ValueError('Incoming ball misses the paddle')
        normal = player.facing @ _swing(kind, 0)[1] @ -Y
        approach = speed.dot(normal)
        departure = V(self.outgoing.launch[1]).dot(normal)
        if departure <= max(0, approach):
            raise ValueError('Ball must separate from the hitting face')
        # Match the normal impulse for a moving paddle with approximate restitution .8.
        # A soft block can absorb pace instead of accelerating the ball.
        before, after = (_swing(kind, dt) for dt in (-.001, .001))
        travel = after[0] + after[1] @ CONTACT - before[0] - before[1] @ CONTACT
        face_speed = (player.facing @ travel).dot(normal) / .002
        self.pace = max(.25, (departure + .8 * approach) / (1.8 * face_speed))
        if self.pace > 3:
            raise ValueError(f'Launch too fast for {kind}')

    def sample(self, ball, t, frame):
        player = self.player
        if self.kind == 'serve' and t < -.21:
            pose = player.stroke(self.kind, t, frame, watch=player.origin + player.facing @ player.release,
                                 pace=self.pace)
            hand = player.objects['Grip.R']
            _key(ball, frame, player.origin + player.facing @ hand.location + Z * .093, Q())
            path = [ball.name, None, hand.name]
        else:
            flight, seconds = (self.outgoing, t) if t >= 0 else (self.incoming, self.arrival + t)
            path = flight.bake(ball, seconds, frame)
            pose = player.stroke(self.kind, t, frame, watch=ball.location, pace=self.pace)
        return {'players': dict([pose]), 'ball': path}


def check_take(scene, tracks):
    """Check saved transforms against physical paths and foot plants before rendering or cache reuse."""
    rigs = {name: {key: scene.objects[value] for key, value in names.items()}
            for name, names in scene['pickleball'].items()}
    flights = {}
    previous = {}
    last_cut = None
    last_launch = None
    for row in tracks:
        frame = row['frame']
        scene.frame_set(frame)
        motion = row.get('motion')
        if not motion or motion['players'].keys() != rigs.keys():
            raise ValueError(f'Frame {frame}: missing pickleball motion')
        if row.get('cut') != last_cut:
            previous = {}
            last_launch = None
            last_cut = row.get('cut')
        name, launch, seconds = motion['ball']
        ball = scene.objects[name]
        position = ball.matrix_world.translation
        if launch:
            if last_launch and last_launch != launch and not any(
                kind in _STROKES and t == 0 for kind, t, _ in motion['players'].values()
            ) and not any(kind in _STROKES and t == 0 for kind, t, _ in previous.values()):
                raise ValueError(f'Frame {frame}: ball changed flight without a hit')
            key = tuple(map(tuple, launch))
            if key not in flights:
                flights[key] = Flight(*launch)
            expected, _, _, rotation = flights[key].at(seconds)
            if (position - expected).length > .001 or abs(rotation.dot(ball.rotation_quaternion)) < .99999:
                raise ValueError(f'Frame {frame}: ball left its flight path')
        elif (position - scene.objects[seconds].matrix_world.translation - Z * .093).length > .001:
            raise ValueError(f'Frame {frame}: ball left the presenting hand')
        last_launch = launch
        for paddle, (kind, t, plants) in motion['players'].items():
            obj = rigs[paddle]
            check_reach(obj, frame)
            last_kind, last_t, planted = previous.get(paddle, (None, 0, {}))
            for pivot in ('Pivot.L', 'Pivot.R'):
                actual = obj[pivot].matrix_world.translation
                if actual.z < -.001 or (actual.z < .0001 and pivot not in plants):
                    raise ValueError(f'Frame {frame}: invalid floor contact {pivot}')
                if pivot not in plants:
                    continue
                anchor = V(plants[pivot])
                if abs(actual.z) > .001 or (actual - anchor).length > .001 or (
                    pivot in planted and (actual - V(planted[pivot])).length > .001
                ):
                    raise ValueError(f'Frame {frame}: sliding foot {pivot}')
            if kind in _STROKES:
                if last_kind == kind and last_t * t < 0:
                    raise ValueError(f'Frame {frame}: sample the impact at zero')
                if t == 0 and (scene.objects[paddle].matrix_world @ CONTACT - position).length > .001:
                    raise ValueError(f'Frame {frame}: missed paddle contact')
            previous[paddle] = kind, t, plants
