"""Bakes the game's seamless PBR texture sets in Blender (Cycles).

Run:  python3 blender/textures.py            (all)   ·   python3 blender/textures.py grass mud
Writes public/tex/<name>_albedo.jpg, <name>_normal.jpg, <name>_arm.jpg (R=ambient occlusion,
G=roughness, B=metalness) — the channel layout three.js expects.
Colours in the node graphs are linear (Blender's scene colour space).
"""
import os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from nodes import Graph, setup_scene, bake_texture

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "tex")
os.makedirs(OUT, exist_ok=True)


def to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def blur_wrap(a, r):
    """Box blur with wrap-around (keeps the texture seamless)."""
    out = a.copy()
    for axis in (0, 1):
        acc = np.zeros_like(out)
        for d in range(-r, r + 1):
            acc += np.roll(out, d, axis=axis)
        out = acc / (2 * r + 1)
    return out


def save(name, res, size, ao_strength=1.2, jpg=True):
    flip = lambda a: np.flipud(a)
    alb = (to_srgb(res["albedo"]) * 255 + 0.5).astype(np.uint8)
    nrm = (np.clip(res["normal"], 0, 1) * 255 + 0.5).astype(np.uint8)
    h = res["data"][..., 0]
    # Cavity-style occlusion from the height: crevices darker than their surroundings
    cav = np.clip(1.0 - np.maximum(blur_wrap(h, max(2, size // 128)) - h, 0) * 6.0 * ao_strength, 0.35, 1.0)
    arm = np.stack([cav, res["data"][..., 1], res["data"][..., 2]], -1)
    arm = (np.clip(arm, 0, 1) * 255 + 0.5).astype(np.uint8)
    for suffix, arr in (("albedo", alb), ("normal", nrm), ("arm", arm)):
        img = Image.fromarray(flip(arr))
        img.save(os.path.join(OUT, f"{name}_{suffix}.jpg"), quality=88 if suffix != "normal" else 92)
    print("wrote", name)


# ---------------------------------------------------------------- Materials
def grass(g):
    big = g.noise(2.0, 4, 0.5, seed=1)
    mid = g.noise(7.0, 6, 0.6, seed=2)
    fine = g.noise(40.0, 4, 0.6, seed=3)
    blades = g.noise(70.0, 3, 0.55, sx=0.5, sy=3.0, seed=4, distortion=0.4)
    clumps = g.voronoi(28.0, seed=6)
    dry = g.smooth(big, 0.52, 0.7)
    soil = g.smooth(g.noise(6.0, 6, 0.65, seed=5), 0.64, 0.74)
    green = g.ramp(mid, [(0.3, (0.025, 0.06, 0.01)), (0.5, (0.045, 0.095, 0.015)), (0.72, (0.075, 0.13, 0.025))])
    col = g.mix(green, g.rgb(0.15, 0.13, 0.045), g.mul(dry, 0.75))
    tips = g.smooth(blades, 0.5, 0.8)
    gaps = g.smooth(blades, 0.42, 0.25)
    col = g.mix(col, g.rgb(0.13, 0.2, 0.045), g.mul(tips, 0.7))
    col = g.mix(col, g.rgb(0.012, 0.025, 0.006), g.mul(gaps, 0.7))
    col = g.mix(col, g.rgb(0.01, 0.02, 0.005), g.mul(g.smooth(clumps, 0.35, 0.05), 0.35))
    col = g.mix(col, g.rgb(0.07, 0.05, 0.03), soil)
    height = g.add(g.add(g.mul(blades, 0.45), g.mul(fine, 0.25)), g.add(g.mul(clumps, 0.3), g.mul(soil, -0.25)))
    rough = g.remap(fine, 0, 1, 0.78, 0.95)
    return dict(albedo=col, height=height, rough=rough, bump=1.0, bump_distance=0.05)


def mud(g):
    base = g.noise(5.0, 6, 0.6, seed=11)
    wet = g.smooth(g.noise(2.5, 4, 0.5, seed=12), 0.45, 0.62)
    cracks = g.voronoi(9.0, feature="DISTANCE_TO_EDGE", seed=13)
    crack = g.mul(g.smooth(cracks, 0.06, 0.0), g.math("SUBTRACT", 1.0, wet))
    peb = g.voronoi(46.0, seed=14)
    pebbles = g.mul(g.smooth(peb, 0.26, 0.12), g.smooth(g.noise(9.0, 2, 0.5, seed=15), 0.5, 0.62))
    fine = g.noise(60.0, 4, 0.7, seed=16)
    col = g.ramp(base, [(0.3, (0.06, 0.045, 0.03)), (0.6, (0.11, 0.08, 0.05)), (0.8, (0.14, 0.11, 0.075))])
    col = g.mix(col, g.rgb(0.035, 0.028, 0.02), g.mul(wet, 0.8))
    col = g.mix(col, g.rgb(0.02, 0.015, 0.01), g.mul(crack, 0.9))
    col = g.mix(col, g.rgb(0.2, 0.18, 0.15), g.mul(pebbles, 0.8))
    height = g.add(g.add(g.mul(base, 0.35), g.mul(fine, 0.15)), g.add(g.mul(crack, -0.3), g.mul(pebbles, 0.4)))
    rough = g.remap(wet, 0, 1, 0.88, 0.32)
    return dict(albedo=col, height=height, rough=rough, bump=1.0, bump_distance=0.05)


def sand(g):
    u, v = g.uv()
    warp = g.noise(4.0, 4, 0.5, seed=21)
    ripple = g.math("SINE", g.add(g.mul(v, 6.2831853 * 14), g.mul(warp, 7.0)))
    ripple = g.remap(ripple, -1, 1, 0, 1)
    grain = g.noise(140.0, 2, 0.5, seed=22)
    patch = g.noise(3.0, 5, 0.6, seed=23)
    damp = g.smooth(g.noise(2.0, 3, 0.5, seed=24), 0.55, 0.7)
    col = g.ramp(patch, [(0.3, (0.42, 0.34, 0.2)), (0.7, (0.55, 0.45, 0.28))])
    col = g.mix(col, g.rgb(0.22, 0.17, 0.1), g.mul(damp, 0.55))
    col = g.mix(col, g.mul(col, 0.7) if False else g.rgb(0.3, 0.24, 0.14), g.mul(g.smooth(ripple, 0.3, 0.0), 0.35))
    col = g.mix(col, g.rgb(0.62, 0.53, 0.36), g.mul(g.smooth(grain, 0.6, 0.85), 0.35))
    height = g.add(g.mul(ripple, 0.6), g.mul(grain, 0.2))
    rough = g.remap(damp, 0, 1, 0.92, 0.55)
    return dict(albedo=col, height=height, rough=rough, bump=0.6, bump_distance=0.02)


def planks(g, light=False, n=7):
    """Boat planks run along u; n planks across v. Weathered, tarred wood."""
    u, v = g.uv()
    vp = g.mul(v, n)
    idx = g.math("FLOOR", vp)
    fr = g.math("FRACT", vp)
    seam = g.mx(g.smooth(fr, 0.045, 0.0), g.smooth(fr, 0.955, 1.0))
    grain = g.noise(9.0, 7, 0.62, sx=0.35, sy=4.0, seed=31, distortion=0.25)
    rings = g.math("FRACT", g.mul(g.noise(3.0, 2, 0.5, sx=0.3, sy=3.0, seed=32), 9.0))
    tone_n = g.math("FRACT", g.mul(g.math("SINE", g.mul(idx, 12.9898)), 43758.5))
    wear = g.smooth(g.noise(4.0, 6, 0.6, seed=33), 0.55, 0.75)
    if light:
        dark, mid, lite = (0.07, 0.045, 0.025), (0.2, 0.13, 0.07), (0.3, 0.21, 0.12)
    else:
        dark, mid, lite = (0.022, 0.014, 0.008), (0.07, 0.042, 0.022), (0.13, 0.085, 0.05)
    col = g.ramp(grain, [(0.25, dark), (0.55, mid), (0.85, lite)])
    col = g.mix(col, g.mix(col, g.rgb(*dark), 1.0), g.mul(g.smooth(rings, 0.8, 1.0), 0.35))
    col = g.mix(col, g.mix(col, g.rgb(*lite), 1.0), g.mul(tone_n, 0.35))
    col = g.mix(col, g.rgb(0.16, 0.15, 0.13), g.mul(wear, 0.45))
    col = g.mix(col, g.rgb(0.008, 0.006, 0.004), seam)
    height = g.add(g.mul(grain, 0.25), g.mul(seam, -0.6))
    rough = g.remap(wear, 0, 1, 0.62, 0.9)
    return dict(albedo=col, height=height, rough=rough, bump=0.7, bump_distance=0.015)


def bark(g):
    fiss = g.voronoi(7.0, feature="DISTANCE_TO_EDGE", sx=1.0, sy=0.25, seed=41)
    ridges = g.smooth(fiss, 0.0, 0.12)
    rough_n = g.noise(25.0, 6, 0.65, seed=42)
    moss = g.smooth(g.noise(3.0, 5, 0.6, seed=43), 0.6, 0.75)
    col = g.ramp(rough_n, [(0.3, (0.04, 0.032, 0.025)), (0.7, (0.11, 0.095, 0.08))])
    col = g.mix(g.rgb(0.012, 0.009, 0.007), col, ridges)
    col = g.mix(col, g.rgb(0.05, 0.07, 0.02), g.mul(moss, 0.5))
    height = g.add(g.mul(ridges, 0.7), g.mul(rough_n, 0.3))
    return dict(albedo=col, height=height, rough=g.remap(rough_n, 0, 1, 0.8, 0.97), bump=1.0, bump_distance=0.04)


def plaster(g):
    base = g.noise(3.0, 6, 0.6, seed=51)
    smear = g.noise(6.0, 5, 0.55, sx=1.0, sy=0.45, seed=52, distortion=1.2)
    cracks = g.mul(g.smooth(g.voronoi(6.0, feature="DISTANCE_TO_EDGE", seed=53), 0.015, 0.0), g.smooth(g.noise(4.0, 3, 0.5, seed=54), 0.55, 0.65))
    straw = g.mul(g.smooth(g.noise(120.0, 2, 0.5, sx=1.0, sy=0.2, seed=55), 0.7, 0.78), 0.6)
    col = g.ramp(base, [(0.3, (0.2, 0.12, 0.06)), (0.7, (0.33, 0.22, 0.12))])
    col = g.mix(col, g.rgb(0.42, 0.3, 0.17), g.mul(g.smooth(smear, 0.55, 0.75), 0.4))
    col = g.mix(col, g.rgb(0.45, 0.36, 0.16), straw)
    col = g.mix(col, g.rgb(0.05, 0.03, 0.02), cracks)
    height = g.add(g.mul(smear, 0.4), g.add(g.mul(base, 0.2), g.mul(cracks, -0.5)))
    return dict(albedo=col, height=height, rough=0.92, bump=0.7, bump_distance=0.03)


def tin(g):
    u, v = g.uv()
    corr = g.remap(g.math("SINE", g.mul(u, 6.2831853 * 10)), -1, 1, 0, 1)
    rust = g.smooth(g.add(g.noise(4.0, 7, 0.65, seed=61), g.mul(g.noise(30, 3, 0.5, seed=62), 0.2)), 0.55, 0.72)
    streak = g.smooth(g.noise(5.0, 4, 0.5, sx=4.0, sy=0.35, seed=63), 0.58, 0.72)
    galv = g.ramp(g.noise(12.0, 4, 0.5, seed=64), [(0.3, (0.22, 0.23, 0.24)), (0.7, (0.38, 0.39, 0.4))])
    rustc = g.ramp(g.noise(20.0, 5, 0.6, seed=65), [(0.3, (0.12, 0.04, 0.012)), (0.7, (0.3, 0.12, 0.04))])
    r = g.mx(rust, g.mul(streak, 0.7))
    col = g.mix(galv, rustc, r)
    height = g.add(g.mul(corr, 0.9), g.mul(r, 0.08))
    return dict(albedo=col, height=height, rough=g.remap(r, 0, 1, 0.38, 0.88), metal=g.remap(r, 0, 1, 0.85, 0.1), bump=1.5, bump_distance=0.05)


def thatch(g):
    strands = g.noise(40.0, 4, 0.6, sx=0.12, sy=2.2, seed=71, distortion=0.3)
    layers = g.math("FRACT", g.add(g.mul(g.uv()[1], 6.0), g.mul(g.noise(3.0, 2, 0.5, seed=72), 0.4)))
    shade = g.smooth(layers, 0.0, 0.35)
    col = g.ramp(strands, [(0.3, (0.04, 0.03, 0.012)), (0.55, (0.2, 0.14, 0.05)), (0.8, (0.36, 0.26, 0.1))])
    col = g.mix(g.rgb(0.02, 0.015, 0.008), col, g.add(g.mul(shade, 0.7), 0.3))
    col = g.mix(col, g.rgb(0.12, 0.11, 0.09), g.mul(g.smooth(g.noise(3, 4, 0.5, seed=73), 0.6, 0.75), 0.5))
    height = g.add(g.mul(strands, 0.6), g.mul(shade, 0.5))
    return dict(albedo=col, height=height, rough=0.95, bump=1.0, bump_distance=0.04)


def weave(g):
    """Woven bamboo mat (chhoi canopies, walls): diagonal twill."""
    u, v = g.uv()
    N = 16
    a = g.mul(g.add(u, v), N)
    b = g.mul(g.sub(u, v), N)
    fa, fb = g.math("FRACT", a), g.math("FRACT", b)
    ia, ib = g.math("FLOOR", a), g.math("FLOOR", b)
    over = g.math("FRACT", g.mul(g.add(ia, g.math("FLOOR", g.mul(ib, 0.5))), 0.5))  # 0 or 0.5 checker-ish
    over = g.smooth(over, 0.2, 0.3)
    ea = g.smooth(g.math("ABSOLUTE", g.sub(fa, 0.5)), 0.5, 0.36)  # 1 in strip middle
    eb = g.smooth(g.math("ABSOLUTE", g.sub(fb, 0.5)), 0.5, 0.36)
    top = g.mixf(eb, ea, over)
    fib = g.noise(90.0, 3, 0.5, seed=81)
    var = g.noise(6.0, 3, 0.5, seed=82)
    col = g.ramp(var, [(0.3, (0.3, 0.2, 0.08)), (0.7, (0.45, 0.32, 0.14))])
    col = g.mix(col, g.rgb(0.55, 0.42, 0.2), g.mul(g.smooth(fib, 0.55, 0.8), 0.4))
    col = g.mix(g.rgb(0.02, 0.014, 0.006), col, g.smooth(top, 0.05, 0.4))
    col = g.mix(col, g.rgb(0.08, 0.075, 0.07), g.mul(g.smooth(g.noise(2.5, 4, 0.5, seed=83), 0.62, 0.75), 0.6))
    height = g.add(top, g.mul(fib, 0.1))
    return dict(albedo=col, height=height, rough=0.85, bump=1.2, bump_distance=0.02)


def cloth(g):
    """Cotton weave, nearly white: tinted per person in the game."""
    u, v = g.uv()
    wx = g.remap(g.math("SINE", g.mul(u, 6.2831853 * 96)), -1, 1, 0, 1)
    wy = g.remap(g.math("SINE", g.mul(v, 6.2831853 * 96)), -1, 1, 0, 1)
    threads = g.mx(wx, wy)
    slub = g.noise(30.0, 3, 0.5, sx=1.0, sy=0.2, seed=91)
    dirt = g.smooth(g.noise(3.0, 5, 0.6, seed=92), 0.6, 0.78)
    col = g.ramp(g.add(g.mul(threads, 0.5), g.mul(slub, 0.5)), [(0.2, (0.55, 0.55, 0.55)), (0.8, (0.8, 0.8, 0.8))])
    col = g.mix(col, g.rgb(0.42, 0.38, 0.32), g.mul(dirt, 0.4))
    height = g.add(g.mul(threads, 0.6), g.mul(slub, 0.2))
    return dict(albedo=col, height=height, rough=0.9, bump=0.5, bump_distance=0.005)


def skin(g):
    mott = g.noise(8.0, 5, 0.55, seed=101)
    pores = g.noise(160.0, 2, 0.5, seed=102)
    col = g.ramp(mott, [(0.3, (0.62, 0.6, 0.58)), (0.7, (0.72, 0.68, 0.66))])
    col = g.mix(col, g.rgb(0.75, 0.6, 0.58), g.mul(g.smooth(g.noise(4, 3, 0.5, seed=103), 0.55, 0.7), 0.25))
    height = g.add(g.mul(pores, 0.4), g.mul(mott, 0.2))
    return dict(albedo=col, height=height, rough=g.remap(pores, 0, 1, 0.5, 0.7), bump=0.25, bump_distance=0.004)


def fur(g):
    """Short animal coat: fine hairs running along u (the length of the body), light and neutral
    so it can be tinted per animal; a few darker patches."""
    hair = g.noise(55.0, 3, 0.5, sx=0.12, sy=1.0, seed=121)
    fine = g.noise(140.0, 2, 0.5, sx=0.2, sy=1.0, seed=122)
    patch = g.smooth(g.noise(2.5, 4, 0.6, seed=123), 0.5, 0.7)
    col = g.ramp(g.add(g.mul(hair, 0.7), g.mul(fine, 0.3)), [(0.3, (0.52, 0.5, 0.47)), (0.7, (0.74, 0.72, 0.68))])
    col = g.mix(col, g.rgb(0.6, 0.58, 0.55), g.mul(patch, 0.3))
    height = g.add(g.mul(hair, 0.6), g.mul(fine, 0.4))
    return dict(albedo=col, height=height, rough=0.85, bump=0.5, bump_distance=0.006)


def croc(g):
    """Crocodile hide: rows of rectangular scales (u runs along the body), dark crevices, mottled bands.
    Mid-toned: the game tints it dark olive on the back and pale on the belly."""
    cells = g.voronoi(6.0, feature="DISTANCE_TO_EDGE", sx=1.0, sy=1.6, seed=111, rand=0.35)
    groove = g.smooth(cells, 0.0, 0.09)
    knob = g.voronoi(6.0, feature="F1", sx=1.0, sy=1.6, seed=111, rand=0.35)
    dome = g.remap(knob, 0.0, 0.5, 1.0, 0.0)
    bands = g.smooth(g.noise(2.5, 4, 0.55, sx=1.0, sy=0.25, seed=112), 0.45, 0.62)
    mott = g.noise(14.0, 4, 0.6, seed=113)
    col = g.ramp(mott, [(0.3, (0.24, 0.26, 0.17)), (0.75, (0.36, 0.37, 0.24))])
    col = g.mix(col, g.rgb(0.1, 0.11, 0.07), g.mul(bands, 0.65))
    col = g.mix(g.rgb(0.05, 0.05, 0.035), col, g.add(g.mul(groove, 0.85), 0.15))
    height = g.add(g.mul(groove, 0.6), g.mul(dome, 0.4))
    return dict(albedo=col, height=height, rough=g.remap(groove, 0, 1, 0.75, 0.5), bump=1.0, bump_distance=0.02)


SETS = {
    "grass": (grass, 1024), "mud": (mud, 1024), "sand": (sand, 1024),
    "planks": (planks, 1024), "planks_light": (lambda g: planks(g, light=True, n=5), 512),
    "bark": (bark, 512), "plaster": (plaster, 1024), "tin": (tin, 512), "thatch": (thatch, 512),
    "weave": (weave, 512), "cloth": (cloth, 512), "skin": (skin, 256), "croc": (croc, 512), "fur": (fur, 512),
}

if __name__ == "__main__":
    names = sys.argv[1:] or list(SETS)
    for name in names:
        fn, size = SETS[name]
        sc, plane = setup_scene()
        g = Graph(name)
        outs = fn(g)
        res = bake_texture(plane, g, outs, size, name)
        save(name, res, size)
