"""Original trailer score for War of Captains: 120 bpm, D minor, synthesised from scratch — no
third-party music. Cuts, the logo hit (2.0 s), the build beats (4–9 s), the chest and the end card land on the beat.
The battle cut (38 s) adds the sea battle at 18–24 s — war drums, brass and the cannon fire, splintering hits, splashes
and the blast seen on screen (cues written by the director) — and plays everything after it 6 s later; the classic
cut is the original 32 s. Usage: python music.py <out.wav> [--cut battle|classic] [--cues cues.json]"""
import array
import json
import math
import random
import sys
import wave

ARGS = sys.argv[1:]
CUT = ARGS[ARGS.index("--cut") + 1] if "--cut" in ARGS else "battle"
CUES = ARGS[ARGS.index("--cues") + 1] if "--cues" in ARGS else None
GAP = 6.0 if CUT == "battle" else 0.0
SR = 44100
DUR = 32.6 + GAP
N = int(SR * DUR)
BEAT = 0.5
L = array.array("d", bytes(8 * N))
R = array.array("d", bytes(8 * N))
SEND = array.array("d", bytes(8 * N))  # reverb send (mono)
rnd = random.Random(7)
TAU = 2 * math.pi
SHIFT = 0.0  # added to every start time (the sections after the battle play GAP later)

NOTE = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}


def hz(name):
    n, o = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((NOTE[n] + 12 * (o + 1) - 69) / 12)


def mix(sig, t0, gain=1.0, pan=0.0, send=0.15):
    """Adds a mono signal at t0 seconds (+ SHIFT; equal-power pan, -1 left … 1 right)."""
    i0 = int((t0 + SHIFT) * SR)
    gl = gain * math.cos((pan + 1) * math.pi / 4)
    gr = gain * math.sin((pan + 1) * math.pi / 4)
    gs = gain * send
    n = min(len(sig), N - i0)
    for k in range(max(0, -i0), n):
        v = sig[k]
        j = i0 + k
        L[j] += v * gl
        R[j] += v * gr
        SEND[j] += v * gs


def noise(n):
    g = rnd.uniform
    return [g(-1, 1) for _ in range(n)]


def onepole(sig, cutoff):
    """Low-pass, cutoff in Hz (a constant or a function of the sample index)."""
    out = [0.0] * len(sig)
    y = 0.0
    fn = callable(cutoff)
    a = 1 - math.exp(-TAU * (cutoff if not fn else 1000) / SR)
    for k, x in enumerate(sig):
        if fn and k % 32 == 0:
            a = 1 - math.exp(-TAU * cutoff(k) / SR)
        y += a * (x - y)
        out[k] = y
    return out


def highpass(sig):
    out = [0.0] * len(sig)
    p = 0.0
    for k, x in enumerate(sig):
        out[k] = x - p
        p = x
    return out


# ---------------------------------------------------------------------------------------------- drums
def kick(gain=0.9):
    n = int(0.45 * SR)
    out = [0.0] * n
    ph = 0.0
    nz = noise(400)
    for k in range(n):
        t = k / SR
        f = 45 + 115 * math.exp(-t * 26)
        ph += TAU * f / SR
        out[k] = math.sin(ph) * math.exp(-t * 7.5) + (nz[k] * 0.35 * math.exp(-t * 300) if k < 400 else 0)
    return out, gain


def taiko(gain=1.0, length=1.0):
    n = int(length * SR)
    out = [0.0] * n
    ph = 0.0
    thump = onepole(noise(n), 900)
    for k in range(n):
        t = k / SR
        f = 38 + 85 * math.exp(-t * 13)
        ph += TAU * f / SR
        out[k] = math.sin(ph) * math.exp(-t * 4.2) + thump[k] * 1.6 * math.exp(-t * 22)
    return out, gain


def snare(gain=0.45):
    n = int(0.26 * SR)
    nz = highpass(noise(n))
    out = [0.0] * n
    for k in range(n):
        t = k / SR
        out[k] = nz[k] * math.exp(-t * 17) + 0.45 * math.sin(TAU * 185 * t) * math.exp(-t * 28)
    return out, gain


def hat(gain=0.1, length=0.05):
    n = int(length * SR)
    nz = highpass(highpass(noise(n)))
    return [nz[k] * math.exp(-k / SR * 70) for k in range(n)], gain


def crash(t0, gain=0.22, length=2.6):
    n = int(length * SR)
    for pan in (-0.6, 0.6):
        nz = highpass(highpass(noise(n)))
        mix([nz[k] * math.exp(-k / SR * 2.0) * min(1, k / 200) for k in range(n)], t0, gain, pan, 0.3)


def boom(t0, big=1.0):
    s, g = taiko(1.0, 1.6)
    mix(s, t0, 1.1 * big, 0, 0.35)
    n = int(2.2 * SR)
    mix([math.sin(TAU * 41 * k / SR) * math.exp(-k / SR * 1.6) for k in range(n)], t0, 0.55 * big, 0, 0.1)
    crash(t0, 0.3 * big, 3.0)


def hit(fn, t0, pan=0.0, send=0.12, scale=1.0):
    s, g = fn()
    mix(s, t0, g * scale, pan, send)


# ---------------------------------------------------------------------------------------------- tonal
def saw_bass(f, dur, gain=0.32):
    n = int((dur + 0.05) * SR)
    raw = [0.0] * n
    ph = 0.0
    for k in range(n):
        ph = (ph + f / SR) % 1.0
        raw[k] = 2 * ph - 1 + 0.5 * math.sin(TAU * f * 0.5 * k / SR)
    out = onepole(onepole(raw, 520), 900)
    rel = int(0.05 * SR)
    for k in range(n):
        t = k / SR
        env = min(1, t / 0.005) * (0.65 + 0.35 * math.exp(-t * 9))
        if k > n - rel:
            env *= (n - k) / rel
        out[k] *= env
    return out, gain


def brass(f, dur, gain=0.15, attack=0.07):
    n = int((dur + 0.35) * SR)
    out = [0.0] * n
    amps = [1 / h ** 1.05 for h in range(1, 11)]
    phs = [rnd.random() * TAU for _ in range(10)]
    for k in range(n):
        t = k / SR
        vib = 1 + 0.004 * math.sin(TAU * 5.2 * t) * min(1, max(0, (t - 0.2) / 0.3))
        bright = min(1, t / 0.12)
        s = 0.0
        for h in range(10):
            s += amps[h] * (bright if h > 2 else 1) * math.sin(phs[h] + TAU * f * (h + 1) * vib * t)
        env = min(1, t / attack)
        if t > dur:
            env *= max(0, 1 - (t - dur) / 0.35)
        out[k] = s * env
    return out, gain


def pad(freqs, dur, gain=0.08, attack=0.5, release=0.7, swell=False):
    n = int((dur + release) * SR)
    raw = [0.0] * n
    for f in (hz(x) if isinstance(x, str) else x for x in freqs):
        for det in (-0.006, 0.0, 0.0065):
            ff = f * (1 + det)
            ph = rnd.random()
            for k in range(n):
                ph += ff / SR
                ph -= int(ph)
                raw[k] += 2 * ph - 1
    out = onepole(onepole(raw, 1700), 2600)
    for k in range(n):
        t = k / SR
        env = (t / dur) ** 1.5 if swell and t < dur else min(1, t / attack)
        if t > dur:
            env *= max(0, 1 - (t - dur) / release)
        out[k] *= env
    return out, gain


def lead(f, dur, gain=0.2):
    n = int((dur + 0.12) * SR)
    out = [0.0] * n
    amps = [1, 0.45, 0.6, 0.28, 0.32, 0.14, 0.18, 0.08]
    for k in range(n):
        t = k / SR
        vib = 1 + 0.005 * math.sin(TAU * 5.6 * t) * min(1, max(0, (t - 0.12) / 0.2))
        s = 0.0
        for h, a in enumerate(amps):
            s += a * math.sin(TAU * f * (h + 1) * vib * t)
        env = min(1, t / 0.015)
        if t > dur:
            env *= max(0, 1 - (t - dur) / 0.12)
        out[k] = s * env
    return out, gain


def bell(f, gain=0.1, length=1.6):
    n = int(length * SR)
    out = [0.0] * n
    for k in range(n):
        t = k / SR
        out[k] = math.sin(TAU * f * t + 2.2 * math.exp(-t * 3) * math.sin(TAU * f * 3.5 * t)) * math.exp(-t * 3.2)
    return out, gain


def pluck(f, gain=0.16, length=0.9):
    n = int(length * SR)
    p = max(2, int(SR / f))
    buf = [rnd.uniform(-1, 1) for _ in range(p)]
    out = [0.0] * n
    for k in range(n):
        i = k % p
        v = buf[i]
        out[k] = v
        buf[i] = 0.5 * (v + buf[(i + 1) % p]) * 0.996
    return out, gain


def clink(t0, gain=0.16):
    n = int(0.35 * SR)
    parts = [(1180, 9), (1730, 12), (2650, 16), (3920, 22)]
    s = [sum(math.sin(TAU * f * k / SR) * math.exp(-k / SR * d) for f, d in parts) / 3 for k in range(n)]
    nz = highpass(noise(300))
    for k in range(300):
        s[k] += nz[k] * math.exp(-k / 40)
    mix(s, t0, gain, 0.25, 0.3)


def whoosh(t0, length=0.45, gain=0.2):
    n = int(length * SR)
    nz = noise(n)
    out = onepole(nz, lambda k: 300 + 5000 * math.sin(math.pi * k / n))
    mix([out[k] * math.sin(math.pi * k / n) ** 2 for k in range(n)], t0 - length * 0.6, gain, 0, 0.25)


def riser(t0, length, gain=0.16):
    n = int(length * SR)
    nz = noise(n)
    out = onepole(nz, lambda k: 200 + 7000 * (k / n) ** 2)
    sw = [0.0] * n
    ph = 0.0
    for k in range(n):
        ph += TAU * (220 + 660 * (k / n) ** 2) / SR
        sw[k] = math.sin(ph) * 0.25
    mix([(out[k] + sw[k]) * (k / n) ** 2 for k in range(n)], t0, gain, 0, 0.3)


def chord(names, t0, dur, inst=brass, gain=None, pans=None):
    for i, nm in enumerate(names):
        s, g = inst(hz(nm), dur)
        mix(s, t0, (gain or g), (pans[i] if pans else (i - (len(names) - 1) / 2) * 0.35), 0.25)


# ---------------------------------------------------------------------------------------------- the battle's sounds
def cannon(t0, pan, gain):
    """A gun: a falling thump, the blast's roar and crack, a low rumble rolling away."""
    n = int(1.3 * SR)
    body = onepole(noise(n), 900)
    rumble = onepole(onepole(noise(n), 160), 160)
    crack = highpass(noise(int(0.03 * SR)))
    out = [0.0] * n
    ph = 0.0
    for k in range(n):
        t = k / SR
        ph += TAU * (38 + 70 * math.exp(-t * 14)) / SR
        v = math.sin(ph) * math.exp(-t * 5.5) * 1.1 + body[k] * 2.4 * math.exp(-t * 10) + rumble[k] * 7 * math.exp(-t * 2.6)
        if k < len(crack):
            v += crack[k] * 0.5 * math.exp(-t * 90)
        out[k] = v * min(1, k / 30)
    mix(out, t0, gain, pan, 0.35)


def crunch(t0, pan, gain):
    """A ball smashing into a hull: a thud, a crack of timber, splinters."""
    n = int(0.5 * SR)
    nz = highpass(onepole(noise(n), 3000))
    out = [0.0] * n
    ph = 0.0
    for k in range(n):
        t = k / SR
        ph += TAU * (70 + 40 * math.exp(-t * 20)) / SR
        out[k] = nz[k] * 3 * math.exp(-t * 22) + math.sin(ph) * 0.8 * math.exp(-t * 12)
    for _ in range(6):
        j = int(rnd.uniform(0.01, 0.25) * SR)
        for k in range(220):
            if j + k < n:
                out[j + k] += rnd.uniform(-1, 1) * 0.6 * math.exp(-k / 40)
    mix(out, t0, gain, pan, 0.25)


def splash(t0, pan, gain):
    """A ball into the sea: a plop and a falling hiss of spray."""
    n = int(0.9 * SR)
    hiss = onepole(noise(n), lambda k: 600 + 3200 * math.exp(-k / SR * 4))
    out = [0.0] * n
    for k in range(n):
        t = k / SR
        out[k] = hiss[k] * 2.2 * min(1, t / 0.015) * math.exp(-t * 4.5) + math.sin(TAU * (180 - 90 * t) * t) * 0.5 * math.exp(-t * 18)
    mix(out, t0, gain, pan, 0.3)


def blast(t0, pan):
    """The magazine: the big boom, a long roll of thunder, burning crackle."""
    boom(t0, 1.25)
    n = int(3.0 * SR)
    r = onepole(onepole(noise(n), 120), 120)
    mix([r[k] * 10 * math.exp(-k / SR * 1.2) * min(1, k / 400) for k in range(n)], t0, 0.6, pan, 0.4)
    m = int(2.0 * SR)
    crackle = [0.0] * m
    for _ in range(90):
        j = int(rnd.uniform(0.05, 1.9) * SR)
        a = rnd.uniform(0.2, 0.7) * (1 - j / m)
        for k in range(160):
            if j + k < m:
                crackle[j + k] += rnd.uniform(-1, 1) * a * math.exp(-k / 25)
    mix(crackle, t0, 0.35, pan, 0.3)


def war_drums(start, bars):
    for b in range(bars):
        t = start + b * 2
        for beat in range(4):
            tb = t + beat * BEAT
            s, g = taiko(0.55 if beat % 2 == 0 else 0.38, 0.8)
            mix(s, tb, g, -0.25 if beat % 2 else 0.25, 0.3)
            if beat in (0, 2):
                hit(kick, tb)
            if beat in (1, 3):
                hit(snare, tb, 0.05, 0.18)
            for e in range(4):
                hit(lambda: hat(0.07 if e % 2 == 0 else 0.045), tb + e * BEAT / 4, 0.3)
        s, g = taiko(0.35, 0.6)
        mix(s, t + 1.75, g, 0.2, 0.3)


def battle(cues):
    # H · 18–24: the sea battle — war drums under brass stabs, the guns, hits and splashes on screen, the blast at 23.0
    crash(18.0, 0.28)
    boom(18.0, 0.55)
    war_drums(18.0, 3)
    bassline(18.0, ["D2", "D2", ("Bb1", "A1")])
    for t, ch in ((18.0, DM), (20.0, BB), (22.0, AM)):
        for off, d in ((0.0, 0.3), (0.75, 0.2), (1.5, 0.4)):
            chord(ch, t + off, d, brass, 0.1)
        s, g = pad(ch, 1.9, 0.05, attack=0.2)
        mix(s, t, g, 0, 0.3)
    riser(23.0, 1.0, 0.14)
    for k in range(4):
        hit(snare, 23.5 + k * BEAT / 4, 0, 0.2, 0.45 + k * 0.1)
    whoosh(24.0)
    base = {"gun": 0.3, "hit": 0.3, "splash": 0.2}
    for c in cues:
        near = min(1.2, max(0.35, 30 / c["dist"]))
        if c["kind"] == "blast":
            blast(c["t"], c["pan"])
        elif c["kind"] == "gun":
            cannon(c["t"], c["pan"], base["gun"] * near)
        elif c["kind"] == "hit":
            crunch(c["t"], c["pan"], base["hit"] * near)
        else:
            splash(c["t"], c["pan"], base["splash"] * near)


# ---------------------------------------------------------------------------------------------- the score
DM = ["D3", "F3", "A3", "D4"]
BB = ["D3", "F3", "Bb3", "D4"]
CM = ["E3", "G3", "C4", "E4"]
AM = ["E3", "A3", "C#4", "E4"]


def groove(start, bars, taiko_on_one=True, hats=True, light=False):
    for b in range(bars):
        t = start + b * 2
        for beat in range(4):
            tb = t + beat * BEAT
            if beat in (0, 2):
                hit(kick, tb, scale=0.8 if light else 1.0)
            if beat in (1, 3) and not light:
                hit(snare, tb, 0.05, 0.18)
            if hats:
                for e in range(2):
                    hit(lambda: hat(0.09 if e == 0 else 0.06), tb + e * BEAT / 2, 0.3)
        if taiko_on_one and not light:
            s, g = taiko(0.6, 0.9)
            mix(s, t, g, -0.1, 0.3)


def bassline(start, roots, eighths=True):
    """roots: one per bar (two per bar when given as tuples)."""
    t = start
    for r in roots:
        halves = r if isinstance(r, tuple) else (r, r)
        for half, root in enumerate(halves):
            f = hz(root)
            pat = [1, 1, 2, 1] if eighths else [1]
            step = BEAT / 2 if eighths else BEAT * 2
            for i, m in enumerate(pat):
                s, g = saw_bass(f * m, step * 0.85)
                mix(s, t + half * BEAT * 2 + i * step, g, 0, 0.05)
        t += 2


MELODY_A = [(0, "A4", 1), (1, "D5", 0.5), (1.5, "D5", 0.5), (2, "D5", 1), (3, "E5", 0.5), (3.5, "F5", 0.5)]
MELODY_B = [(4, "F5", 1), (5, "E5", 0.5), (5.5, "D5", 0.5), (6, "C5", 1), (7, "A4", 1)]
MELODY_C = [(8, "G4", 0.5), (8.5, "A4", 0.5), (9, "C5", 1), (10, "E5", 1), (11, "C#5", 0.5), (11.5, "E5", 0.5)]


def melody(start, notes, inst=lead, gain=None, octave=1.0, pan=0.15):
    for b, nm, d in notes:
        s, g = inst(hz(nm) * octave, d * BEAT * 0.92)
        mix(s, start + b * BEAT, gain or g, pan, 0.3)


def score():
    # A · 0–4: a swell out of the sea, the logo hit at 2.0
    s, g = pad(["D2", "A2", "D3"], 2.0, 0.11, swell=True, release=0.3)
    mix(s, 0.0, g, 0, 0.3)
    riser(0.3, 1.7, 0.14)
    for i, t in enumerate([0.0, 0.5, 1.0, 1.25, 1.5, 1.625, 1.75, 1.8125, 1.875, 1.9375]):
        s, g = taiko(0.25 + i * 0.05, 0.6)
        mix(s, t, g, (-0.3 if i % 2 else 0.3), 0.3)
    boom(2.0)
    chord(DM, 2.0, 1.7, brass, 0.15)
    s, g = pad(["D3", "A3", "D4", "F4"], 2.0, 0.07)
    mix(s, 2.0, g, 0, 0.35)
    for k in range(8):
        hit(snare, 3.5 + k * BEAT / 4, 0.0, 0.2, 0.35 + k * 0.08)
    whoosh(4.0)

    # B · 4–10: building — groove, bass ostinato, a hammer clink on every new building
    groove(4.0, 3)
    bassline(4.0, ["D2", "Bb1", ("C2", "A1")])
    for t, ch in ((4.0, DM), (6.0, BB), (8.0, CM)):
        chord(ch, t, 0.3, brass, 0.11)
        s, g = pad(ch, 1.8, 0.04)
        mix(s, t, g, 0, 0.3)
    for t in (4.0, 5.0, 6.0, 7.0, 8.0, 9.0):
        clink(t + 0.02)
    crash(4.0, 0.2)

    # C · 10–12: training — the groove drives on into a snare fill
    groove(10.0, 1)
    bassline(10.0, ["D2"])
    chord(DM, 10.0, 0.3, brass, 0.12)
    for k in range(8):
        hit(snare, 11.5 + k * BEAT / 4, 0.0, 0.2, 0.4 + k * 0.08)
    whoosh(12.0)

    # D · 12–18: the fleet sails — the shanty theme
    crash(12.0, 0.26)
    groove(12.0, 3)
    bassline(12.0, ["D2", "Bb1", ("C2", "A1")])
    for t, ch, d in ((12.0, DM, 2.0), (14.0, BB, 2.0), (16.0, CM, 1.0), (17.0, AM, 1.0)):
        s, g = pad(ch, d, 0.06, attack=0.15, release=0.3)
        mix(s, t, g, 0, 0.3)
    melody(12.0, MELODY_A + MELODY_B + MELODY_C)
    melody(12.0, MELODY_A + MELODY_B + MELODY_C, brass, 0.05, 0.5, -0.2)

    # (the battle cut: the sea battle, then everything after it GAP later)
    global SHIFT
    if GAP:
        with open(CUES, encoding="utf-8") as f:
            battle(json.load(f))
        SHIFT = GAP

    # E · 18–22: the voyage home — tension on A, a rise, the chest bursts at 21.0
    crash(18.0, 0.2)
    groove(18.0, 1, light=True)
    bassline(18.0, ["A1"])
    s, g = pad(AM, 3.0, 0.07, attack=0.3, release=0.2)
    mix(s, 18.0, g, 0, 0.3)
    riser(19.0, 2.0, 0.16)
    hit(kick, 20.0)
    hit(kick, 20.5)
    for k in range(8):
        hit(snare, 20.5 + k * BEAT / 4, 0.0, 0.2, 0.4 + k * 0.09)
    boom(21.0, 0.85)
    chord(DM, 21.0, 0.6, brass, 0.13)
    for i, nm in enumerate(["D6", "F6", "A6", "D7", "F7", "A7"]):
        s, g = bell(hz(nm), 0.09)
        mix(s, 21.0 + i * 0.05, g, -0.5 + i * 0.2, 0.4)
    for i in range(14):  # a jingle of coins
        s, g = bell(hz(rnd.choice(["A6", "C7", "D7", "E7", "F7", "A7"])), 0.045, 0.6)
        mix(s, 21.05 + rnd.random() * 0.8, g, rnd.uniform(-0.8, 0.8), 0.4)
    groove(21.0, 1, hats=True)  # one more bar (21–23 is cut by the night)

    # F · 22–26: night in port — plucks, a soft pad, the clans
    s, g = pad(["D3", "A3", "E4", "F4"], 2.0, 0.07, attack=0.4)
    mix(s, 22.0, g, 0, 0.4)
    s, g = pad(["D3", "F3", "Bb3", "D4"], 2.0, 0.07, attack=0.3)
    mix(s, 24.0, g, 0, 0.4)
    for t, f in ((22.0, "D2"), (24.0, "Bb1")):
        s, g = saw_bass(hz(f), 1.9, 0.22)
        mix(s, t, g, 0, 0.1)
    arp = ["D4", "F4", "A4", "E5", "A4", "F4", "D4", "A4"]
    arp2 = ["D4", "F4", "Bb4", "D5", "Bb4", "F4", "D4", "F4"]
    for i in range(16):
        nm = (arp if i < 8 else arp2)[i % 8]
        s, g = pluck(hz(nm), 0.15)
        mix(s, 22.0 + i * BEAT / 2, g, -0.3 + (i % 4) * 0.2, 0.45)
        hit(lambda: hat(0.035, 0.04), 22.0 + i * BEAT / 2 + BEAT / 4, 0.4, 0.2)
    s, g = taiko(0.5, 1.2)
    mix(s, 24.0, g, 0, 0.4)
    s, g = bell(hz("A5"), 0.08)
    mix(s, 24.0, g, 0.3, 0.5)
    riser(25.0, 1.0, 0.15)
    for k in range(4):
        hit(snare, 25.5 + k * BEAT / 4, 0, 0.2, 0.4 + k * 0.1)

    # G · 26–32: the finale — the theme in full, the end card hit at 28.5, ring out
    crash(26.0, 0.28)
    hit(kick, 26.0)
    s, g = taiko(1.0, 1.0)
    mix(s, 26.0, g, 0, 0.3)
    groove(26.0, 1)
    bassline(26.0, ["D2"])
    s, g = pad(DM, 2.5, 0.07, attack=0.1, release=0.3)
    mix(s, 26.0, g, 0, 0.3)
    melody(26.0, MELODY_A, brass, 0.12, 1.0, 0.1)
    melody(26.0, MELODY_A, lead, 0.16, 1.0, -0.15)
    melody(26.0, [(4, "F5", 0.5)], brass, 0.12)
    melody(26.0, [(4, "F5", 0.5)], lead, 0.16)
    for k in range(2):
        hit(snare, 28.25 + k * 0.125, 0, 0.2, 0.6)
    boom(28.5, 1.15)
    chord(["D3", "A3", "D4", "F4", "A4"], 28.5, 2.6, brass, 0.14)
    s, g = lead(hz("D5"), 2.4, 0.16)
    mix(s, 28.5, g, 0, 0.4)
    s, g = pad(["D2", "D3", "A3", "D4", "F4"], 2.6, 0.08, attack=0.05, release=1.2)
    mix(s, 28.5, g, 0, 0.4)
    s, g = bell(hz("D6"), 0.08, 2.5)
    mix(s, 28.5, g, 0.2, 0.5)


def reverb():
    out_l = array.array("d", bytes(8 * N))
    out_r = array.array("d", bytes(8 * N))
    for out, combs, aps in ((out_l, [1307, 1637, 1811, 1931], [220, 74]), (out_r, [1361, 1601, 1777, 1979], [233, 80])):
        acc = [0.0] * N
        for d in combs:
            buf = [0.0] * d
            fb = 0.83
            damp = 0.3
            lp = 0.0
            i = 0
            for k in range(N):
                y = buf[i]
                lp = y * (1 - damp) + lp * damp
                buf[i] = SEND[k] + lp * fb
                acc[k] += y
                i += 1
                if i == d:
                    i = 0
        for d in aps:
            buf = [0.0] * d
            i = 0
            for k in range(N):
                b = buf[i]
                x = acc[k]
                y = -x * 0.7 + b
                buf[i] = x + b * 0.7
                acc[k] = y
                i += 1
                if i == d:
                    i = 0
        for k in range(N):
            out[k] = acc[k] * 0.07
    return out_l, out_r


def main(path):
    score()
    wl, wr = reverb()
    mx = 0.0
    for k in range(N):
        L[k] += wl[k]
        R[k] += wr[k]
    # fade the tail, soft-limit, normalise to -1 dBFS
    fade0 = int((30.6 + GAP) * SR)
    for k in range(fade0, N):
        f = max(0.0, 1 - (k - fade0) / (N - fade0)) ** 1.5
        L[k] *= f
        R[k] *= f
    for buf in (L, R):
        for k in range(N):
            buf[k] = math.tanh(buf[k] * 1.4)
            mx = max(mx, abs(buf[k]))
    gain = 0.89 / mx
    frames = array.array("h", bytes(4 * N))
    for k in range(N):
        frames[2 * k] = int(max(-32767, min(32767, L[k] * gain * 32767)))
        frames[2 * k + 1] = int(max(-32767, min(32767, R[k] * gain * 32767)))
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(frames.tobytes())
    print("wrote", path, f"{DUR} s")


if __name__ == "__main__":
    main(sys.argv[1])
