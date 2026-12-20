"""uv run --with numpy --with pillow finish_hip_turn.py [pip|mpfb] [preview]"""
import json
import math
from pathlib import Path
import subprocess
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from frames import write_frames

root = Path(__file__).resolve().parents[1] / 'out/bouldering'
src = root / 'Hip Turn'
label = 'Pip' if 'pip' in sys.argv else 'MPFB' if 'mpfb' in sys.argv else 'Crux Lab'
out = root / f'Hip Turn - {label}'
tracks = json.loads((out / 'tracking.json').read_text())
words = json.loads((src / 'words.json').read_text())['words']
for word in words[22:]:
    word['start'] -= 6.6
    word['end'] -= 6.6
fps = 30
rate = 24000
length = len(tracks) / fps


def score():
    with wave.open(str(src / 'voice.wav')) as wav:
        assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) == (rate, 1, 2)
        pcm = np.frombuffer(wav.readframes(wav.getnframes()), dtype='<i2') / 32768
    voice = np.zeros(round(length * rate))
    first, second = round(1.9 * rate), round(8.5 * rate)
    voice[:first] = pcm[:first]
    voice[first:first + len(pcm) - second] = pcm[second:]
    ramp = np.linspace(0, 1, 200)
    voice[first-200:first] *= ramp[::-1]
    voice[first:first+200] *= ramp
    bed = np.zeros_like(voice)
    fx = np.zeros_like(voice)
    rng = np.random.default_rng(29)

    def sound(bus, at, seconds, frequency, gain, decay, noise=0, drop=0, attack=.007):
        start = round(at * rate)
        clip = bus[start:start + round(seconds * rate)]
        t = np.arange(len(clip)) / rate
        phase = 2 * math.pi * (frequency * t + drop * (1 - np.exp(-32 * t)) / 32)
        tone = np.sin(phase) + .21 * np.sin(2.002 * phase)
        if noise:
            grain = rng.standard_normal(len(t))
            tone = (1 - noise) * tone + noise * np.convolve(grain, [.25, .5, .25], 'same')
        env = np.minimum(t / attack, 1) * np.exp(-decay * t) * np.minimum((seconds - t) * 60, 1)
        clip += gain * env * tone

    # A muted pluck and heartbeat. Leave space around the question and the toe pivot.
    for i in range(54):
        at = .13 + i * .52
        if 3.9 < at < 5.5 or 11.2 < at < 14.25:
            continue
        base = [146.83, 116.54, 174.61, 130.81][i // 8 % 4]
        if i % 2 == 0:
            sound(bed, at, .42, 53, .105, 12, drop=94)
            sound(bed, at, .85, base / 2, .058, 3.2, attack=.03)
        sound(bed, at, .85, base * [2, 3, 4, 3, 2, 4, 6, 3][i % 8], .028, 5)
        sound(bed, at + .26, .072, 0, .029, 43, noise=1, attack=.002)
    for at in (1.29, 5.24, 10.92, 14.11, 17.38, 19.3, 23.72, 26.22):
        sound(fx, at, .52, 0, .052, 6, noise=1, attack=.22)
    for at in (.69, 5.97, 8.91, 15.38, 22.97):
        sound(fx, at, .19, 238, .087, 25, noise=.24, drop=370)
    for at in (1.65, 13.14, 13.47, 24.02):
        sound(fx, at, .28, 660, .048, 10, noise=.72, drop=140, attack=.065)
    for at in (2.8, 18.14, 25.85):
        sound(fx, at, .32, 91, .28, 17, drop=120, attack=.002)
        sound(fx, at, .19, 0, .22, 27, noise=1, attack=.001)
        sound(fx, at + .035, .55, 587.33, .04, 7)
        sound(fx, at + .119, .66, 880, .028, 6)
    for i, value in enumerate((293.66, 440, 587.33)):
        sound(bed, 26.75 + i * .12, 1, value, .046, 3.2)
    # 100 ms of dialogue look-ahead; slow release between phrases.
    peaks = np.max(np.abs(voice.reshape(-1, rate // 100)), axis=1)
    speech = np.minimum(1, np.convolve(peaks, np.ones(24) / 24, 'same') * 9)
    bed *= np.repeat(1 - .61 * speech, rate // 100)
    mix = voice + fx + bed
    mix[-rate//2:] *= np.linspace(1, 0, rate//2)
    with wave.open(str(out / 'mix.wav'), 'wb') as wav:
        wav.setparams((1, 2, rate, 0, 'NONE', ''))
        wav.writeframes((mix * (30300 / np.max(np.abs(mix)))).astype('<i2').tobytes())


cream = '#fff7df'
orange = '#ff713e'
ice = '#6edbff'
ink = '#101426'
font = '/System/Library/Fonts/Avenir Next.ttc'
heavy = ImageFont.truetype(font, 78, index=8)
small = ImageFont.truetype(font, 34, index=8)
fine = ImageFont.truetype(font, 28, index=4)
# Caption cuts follow phrases, not a fixed number of words.
groups = [(0, 1), (2, 3), (4, 6), (22, 23), (24, 25), (26, 27), (28, 31),
          (32, 34), (35, 37), (38, 40), (41, 42), (43, 45), (46, 47), (48, 50),
          (51, 52), (53, 55), (56, 59), (60, 60), (61, 62), (63, 65), (66, 69),
          (70, 72), (73, 75), (76, 77), (78, 81), (82, 83), (84, 86), (87, 89), (90, 92)]


def caption(start, end):
    line = words[start:end+1]
    label = ' '.join(w['text'] for w in line)
    face = heavy.font_variant(size=min(78, int(78 * 883 / heavy.getlength(label))))
    x = (1040 - face.getlength(label)) / 2
    strip = Image.new('RGBA', (1080, 134))
    d = ImageDraw.Draw(strip)
    for i, word in enumerate(line):
        color = '#ffda73' if i == len(line) - 1 else 'white'
        d.text((x, 88), word['text'], font=face, fill=color, anchor='ls', stroke_width=6, stroke_fill='#0b1021')
        x += face.getlength(word['text'] + ' ')
    return strip


captions = [(words[a]['start'], words[b]['end'] + .15, caption(a, b)) for a, b in groups]
shade = Image.new('RGBA', (1, 1920))
shade.putdata([(8, 12, 31, round(147 * max(0, 1 - y / 440, (y - 1200) / 720)**1.4)) for y in range(1920)])
shade = shade.resize((1080, 1920))
brand = ImageDraw.Draw(shade)
for x in (72, 93):
    brand.polygon([(x, 174), (x+15, 174), (x+30, 141), (x+15, 141)], fill=orange)
brand.text((137, 158), 'CRUX LAB', font=small, anchor='lm', fill=cream)
brand.text((520, 1653), 'AI-generated voice  ·  3D illustration', font=fine, anchor='mm', fill='#e3e6ef')


def composite(file, i):
    t = i / fps
    p = tracks[i]
    with Image.open(file) as raw:
        img = raw.convert('RGB')
    if img.width != 1080:
        img = img.resize((1080, 1920))
    img.paste(shade, mask=shade)
    d = ImageDraw.Draw(img)

    def line(points, color):
        for width, c in ((13, ink), (7, color)):
            d.line(points, fill=c, width=width, joint='curve')

    def dot(point, color):
        x, y = point
        d.ellipse((x-16, y-16, x+16, y+16), fill=color, outline=ink, width=4)

    def ring(point, r, color):
        x, y = point
        d.ellipse((x-r-3, y-r-3, x+r+3, y+r+3), outline=ink, width=12)
        d.ellipse((x-r, y-r, x+r, y+r), outline=color, width=6)

    if .54 <= t <= 1.34:
        ring(p['hold'], 236 + round(24 * max(0, 1 - (t-.54)*6)), '#ffda73')
    if 5.9 <= t < 7.13 or 15.17 <= t < 16.02 or 22.94 <= t < 25.12:
        color = orange if t < 7.13 or 22.94 <= t < 24.12 else ice
        line([tuple(p['left']), tuple(p['right'])], color)
        for side in ('left', 'right'):
            dot(p[side], color)
    if 8.82 <= t < 10.91 or 16.66 <= t < 17.46:
        color = orange if t < 11 else ice
        x, y = p['shoulder']
        dx, dy = p['hold'][0] - x, p['hold'][1] - y
        count = max(1, round(math.hypot(dx, dy) / 38))
        for j in range(count):
            line([(x + dx * k / count, y + dy * k / count) for k in (j, j+.5)], color)
        dot((x, y), color)
    if 12.39 <= t < 14.14:
        x, y = p['toe']
        ring((x, y), 57, '#ffda73')
        angle = min(1, (t - 12.39) / .8)
        arc = [(x + 181 * math.sin(u / 40 - .76), y - 324 - 102 * math.cos(u / 40 - .76))
               for u in range(11 + int(50 * angle))]
        line(arc, ice)
        a, b = arc[-1]
        line([(a-7, b-39), (a, b), (a-37, b+10)], ice)
    for start, end, strip in reversed(captions):
        if start > t:
            continue
        if t < end:
            img.paste(strip, (0, 1392 + round(12 * max(0, 1 - (t-start)*11)**2)), strip)
        break
    return img


if 'preview' in sys.argv:
    sheet = Image.new('RGB', (5*288, 3*512))
    for j, path in enumerate(sorted(out.glob('check-*.png'))):
        img = composite(path, int(path.stem.split('-')[1]) - 1)
        sheet.paste(img.resize((288, 512)), (j % 5 * 288, j // 5 * 512))
    sheet.save(out / 'Storyboard.jpg', quality=93)
else:
    score()
    video = (['-c:v', 'h264_videotoolbox', '-q:v', '80', '-profile:v', 'high']
             if label in ('Pip', 'MPFB') and sys.platform == 'darwin' else ['-c:v', 'libx264', '-preset', 'fast', '-crf', '16'])
    command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo',
               '-pix_fmt', 'rgb24', '-s', '1080x1920', '-r', '30', '-i', '-', '-i', str(out / 'mix.wav'),
               '-vf', 'eq=saturation=1.09:contrast=1.025,scale=out_color_matrix=bt709,format=yuv420p',
               '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
               '-af', 'loudnorm=I=-14:TP=-1.5:LRA=8', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k',
               *video, '-movflags', '+faststart', str(out / 'video.mp4')]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        write_frames(encoder.stdin, lambda i: composite(out / 'frames' / f'shot_{i+1:04}.png', i), len(tracks))
    if encoder.returncode:
        raise SystemExit(encoder.returncode)
