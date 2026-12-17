"""The engine nouka, modelled plank by plank.

Matches the game's hull shape exactly (same station() as boat.js), so the game's invisible lid
and bilge water still fit. Game axes are used throughout and converted with G(): game (x, y, z)
= right, up, forward (bow) → Blender (x, -z, y).
Exports public/models/boat.glb with separately named pieces the game animates:
hull, canopy, engine_body, flywheel, shaft, prop, lantern.
"""
import math, os, sys, random
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, Matrix
from common import reset, material, mesh_from_bmesh, activate, apply_mods, shade_smooth, join, export, box_uv

random.seed(3)
reset()
G = lambda x, y, z: Vector((x, -z, y))
L, BEAM = 7.6, 1.15

def station(t):
    s = math.sin(math.pi * t)
    return dict(z=(t - 0.5) * L, w=BEAM * s ** 0.55,
                top=0.55 + (1.1 if t > 0.5 else 0.42) * abs(2 * t - 1) ** 3.2,
                bottom=-0.4 * s ** 0.45)

def sec(st, a):
    """Point on the hull section at angle a (-pi/2 = port gunwale, 0 = keel, pi/2 = starboard)."""
    return (st["w"] * math.sin(a), st["bottom"] + (st["top"] - st["bottom"]) * (1 - math.cos(a)), st["z"])

M = {
    "planks": material("planks", (0.08, 0.05, 0.03), 0.75),
    "light": material("planks_light", (0.25, 0.17, 0.09), 0.75),
    "weave": material("weave", (0.4, 0.3, 0.12), 0.85),
    "bamboo": material("bamboo", (0.35, 0.3, 0.1), 0.55),
    "paint": material("engine_paint", (0.05, 0.16, 0.1), 0.45, 0.3),
    "steel": material("steel", (0.55, 0.56, 0.58), 0.3, 1.0),
    "dark": material("dark_metal", (0.02, 0.02, 0.022), 0.45, 0.8),
    "red": material("tank_red", (0.45, 0.03, 0.02), 0.4, 0.2),
    "brass": material("brass", (0.6, 0.42, 0.15), 0.3, 1.0),
    "glass": material("lamp_glass", (0.9, 0.75, 0.45), 0.05),
    "rope": material("rope", (0.3, 0.24, 0.13), 0.95),
    "stem": material("stem_wood", (0.042, 0.027, 0.016), 0.92),
}

# ---------------------------------------------------------------- Hull: 7 overlapping strakes a side
NS, STRAKES, SUB = 64, 7, 3
hull_parts = []
for side in (-1, 1):
    for k in range(STRAKES):
        bm = bmesh.new()
        uv_l = bm.loops.layers.uv.new()
        a0 = side * (math.pi / 2) * (k / STRAKES)
        a1 = side * (math.pi / 2) * ((k + 1) / STRAKES) * 1.015  # overlap the next strake slightly
        grid = []
        for i in range(NS + 1):
            t = i / NS
            st = station(t)
            row = []
            for j in range(SUB + 1):
                a = a0 + (a1 - a0) * j / SUB
                x, y, z = sec(st, a)
                # clinker: each strake sits a hair proud of the one below
                n = Vector((math.sin(a), -math.cos(a), 0)).normalized() if abs(a) > 1e-4 else Vector((0, -1, 0))
                off = 0.004 * k * min(1.0, math.sin(math.pi * t) / 0.35)
                row.append(bm.verts.new(G(x + n.x * off, y + n.y * off, z)))
            grid.append(row)
        for i in range(NS):
            for j in range(SUB):
                q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]) if side > 0 else (grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j])
                f = bm.faces.new(q)
                for lp in f.loops:
                    ii = next(r for r in range(NS + 1) if lp.vert in grid[r])
                    jj = grid[ii].index(lp.vert)
                    lp[uv_l].uv = (ii / NS * 4.0, (k + jj / SUB * 0.93 + 0.035) / STRAKES)
        ob = mesh_from_bmesh("strake", bm, M["planks"])
        so = ob.modifiers.new("so", "SOLIDIFY"); so.thickness = 0.03; so.offset = 1.0
        apply_mods(ob)
        hull_parts.append(ob)

def tube_along(name, pts, r, mat, seg=8, close=False):
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        p = Vector(p)
        d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized(); v = d.cross(u).normalized()
        rr = r(i / (len(pts) - 1)) if callable(r) else r
        rings.append([bm.verts.new(p + (u * math.cos(a) + v * math.sin(a)) * rr) for a in [s / seg * math.tau for s in range(seg)]])
    for i in range(len(rings) - 1):
        for s in range(seg):
            bm.faces.new((rings[i][s], rings[i][(s + 1) % seg], rings[i + 1][(s + 1) % seg], rings[i + 1][s]))
    ob = mesh_from_bmesh(name, bm, mat)
    shade_smooth(ob)
    return ob

# Stem and stern deadwood: where the two sides converge at each end, a solid timber fills the hull
# section, so there is never a slit of light between the port and starboard planks.
def end_fill(t0, t1, n=10, hw=0.075):
    """A slim stem/stern timber on the centre line (hw = its half-thickness), following the hull's
    shape from the keel to the gunwale, so the seam where the sides meet is always closed."""
    bm = bmesh.new()
    rings = []
    for i in range(n + 1):
        t = t0 + (t1 - t0) * i / n
        st = station(t)
        # rise smoothly out of the floor at the inboard end, so there's no blunt wall facing the crew
        inboard = (i / n) if t0 > 0.5 else (1 - i / n)
        rise = min(1.0, inboard / 0.45) ** 0.8
        ring = []
        for j in range(17):
            a = -math.pi / 2 + math.pi * j / 16
            x, y, z = sec(st, a)
            y = st["bottom"] + (y - st["bottom"]) * max(rise, 0.04)
            ring.append(bm.verts.new(G(max(-hw, min(hw, x * 0.985)), y + 0.006, z)))
        rings.append(ring)
    m = len(rings[0])
    for i in range(n):
        for j in range(m):  # the U of the section, closed across the top
            j2 = (j + 1) % m
            bm.faces.new((rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j]))
    bm.faces.new(rings[0]); bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_from_bmesh("deadwood", bm, M["stem"])
    box_uv(ob, 0.6)
    return ob
hull_parts.append(end_fill(0.9, 1.0))     # stem at the bow
hull_parts.append(end_fill(0.0, 0.08))    # stern post

# Gunwale rails, keel, stem and stern posts
for side in (-1, 1):
    pts = []
    for i in range(NS + 1):
        x, y, z = sec(station(i / NS), side * math.pi / 2)
        pts.append(G(x, y + 0.01, z))
    hull_parts.append(tube_along("rail", pts, 0.032, M["light"], 6))
pts = [G(*sec(station(i / NS), 0.0)) - Vector((0, 0, 0.03)) for i in range(2, NS - 1)]
hull_parts.append(tube_along("keel", pts, 0.035, M["planks"], 6))
# Raised bow: a curled stem post
bow = [G(0, -0.15 + 0.9 * (i / 10) ** 1.6 + 0.05, 3.55 + 0.32 * math.sin(i / 10 * 1.4)) for i in range(11)]
hull_parts.append(tube_along("stem", bow, lambda t: 0.05 - 0.025 * t, M["planks"], 8))

# Ribs (frames) inside the hull
for i in range(4, NS - 3, 4):
    st = station(i / NS)
    if st["w"] < 0.25:
        continue
    pts = []
    for j in range(17):
        a = -math.pi / 2 + math.pi * j / 16
        x, y, z = sec(st, a)
        pts.append(G(x * 0.965, y + 0.012, z))
    hull_parts.append(tube_along("rib", pts, 0.022, M["light"], 5))

# Floorboards and thwarts (seats)
def plank(name, size, at, mat, rot=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot, 3, "Z"))
    bmesh.ops.translate(bm, verts=bm.verts, vec=at)
    ob = mesh_from_bmesh(name, bm, mat)
    box_uv(ob, 0.5)
    return ob
def half_width_at(st, y):
    if y <= st["bottom"]: return 0.0
    if y >= st["top"]: return st["w"]
    c = 1 - (y - st["bottom"]) / (st["top"] - st["bottom"])
    return st["w"] * math.sin(math.acos(max(-1, min(1, c))))
for k in range(6):
    x = -0.62 + k * 0.248
    ok = [station(i / 200)["z"] for i in range(201) if half_width_at(station(i / 200), -0.09) > abs(x) + 0.14]
    if not ok:
        continue
    z0, z1 = min(ok), max(ok)
    hull_parts.append(plank("floor", (0.23, z1 - z0, 0.03), G(x, -0.105, (z0 + z1) / 2), M["light"]))
for z in (-1.55, 1.75, 2.45):
    st = station(z / L + 0.5)
    hull_parts.append(plank("thwart", (st["w"] * 2 * 0.92, 0.22, 0.04), G(0, 0.38, z), M["light"]))
# Engine bed at the stern
hull_parts.append(plank("bed", (0.95, 0.65, 0.12), G(0, 0.6, -3.05), M["light"]))
for ob in hull_parts:
    if ob.name.startswith(("rail", "keel", "stem", "rib")):
        box_uv(ob, 0.6)
hull = join(hull_parts, "hull")
shade_smooth(hull, 45)

# ---------------------------------------------------------------- Chhoi canopy: bamboo hoops and a woven mat
R, CL, CZ, CY = 0.95, 2.8, 0.1, 0.45
bm = bmesh.new(); uv_l = bm.loops.layers.uv.new()
NA, NZ = 24, 12
grid = []
for j in range(NZ + 1):
    z = CZ - CL / 2 + CL * j / NZ
    row = []
    for i in range(NA + 1):
        a = math.pi * i / NA
        sag = 0.015 * math.sin(a) * math.sin(math.pi * j / NZ * NZ / 2) ** 2  # mat sags between hoops
        row.append(bm.verts.new(G(math.cos(a) * (R - sag), CY + math.sin(a) * (R - sag), z)))
    grid.append(row)
for j in range(NZ):
    for i in range(NA):
        f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
        for lp, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
            lp[uv_l].uv = (ii / NA * 2.0, jj / NZ * 2.0)
mat_ob = mesh_from_bmesh("mat", bm, M["weave"])
so = mat_ob.modifiers.new("so", "SOLIDIFY"); so.thickness = 0.012
apply_mods(mat_ob); shade_smooth(mat_ob)
can = [mat_ob]
for j in range(0, NZ + 1, 3):
    z = CZ - CL / 2 + CL * j / NZ
    can.append(tube_along("hoop", [G(math.cos(math.pi * i / 20) * (R + 0.012), CY + math.sin(math.pi * i / 20) * (R + 0.012), z) for i in range(21)], 0.022, M["bamboo"], 6))
for side in (-1, 1):  # side poles along the bottom edges
    can.append(tube_along("pole", [G(side * (R + 0.01), CY + 0.02, CZ - CL / 2 - 0.1), G(side * (R + 0.01), CY + 0.02, CZ + CL / 2 + 0.1)], 0.028, M["bamboo"], 6))
canopy = join(can, "canopy")

# ---------------------------------------------------------------- Long-tail engine (engine-group local coordinates)
def cube(name, size, at, mat, bevel=0.01):
    ob = plank(name, size, G(*at), mat)
    if bevel:
        bv = ob.modifiers.new("bv", "BEVEL"); bv.width = bevel; bv.segments = 2
        apply_mods(ob)
    return ob
def cyl(name, r, depth, at, mat, axis="x", seg=20, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    rot = {"x": Matrix.Rotation(math.pi / 2, 3, "Y"), "y": Matrix.Identity(3), "z": Matrix.Rotation(math.pi / 2, 3, "X")}[axis]
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=rot)   # axis given in game terms (y = up)
    bmesh.ops.translate(bm, verts=bm.verts, vec=G(*at))
    ob = mesh_from_bmesh(name, bm, mat)
    shade_smooth(ob, 40)
    return ob

eng = []
eng.append(cube("crankcase", (0.42, 0.5, 0.3), (0, 0.15, 0.05), M["paint"], 0.03))
eng.append(cube("cylinder", (0.3, 0.32, 0.26), (0, 0.42, 0.05), M["paint"], 0.02))
for k in range(7):  # cooling fins on the cylinder head
    eng.append(cube("fin", (0.36, 0.34, 0.012), (0, 0.32 + k * 0.035, 0.05), M["dark"], 0))
eng.append(cube("head", (0.34, 0.32, 0.08), (0, 0.6, 0.05), M["dark"], 0.02))
eng.append(cyl("tank", 0.11, 0.42, (0, 0.78, -0.05), M["red"], "x", 18))
eng.append(cyl("cap", 0.03, 0.04, (0, 0.9, -0.05), M["brass"], "y", 10))
eng.append(cyl("airfilter", 0.07, 0.08, (0.2, 0.55, -0.12), M["dark"], "x", 14))
# Exhaust pipe: out of the head, up and back, ending at the smoke point (-0.17, 1.22, -0.1)
ex = [G(-0.12, 0.55, 0.05), G(-0.2, 0.6, 0.0), G(-0.21, 0.75, -0.08), G(-0.18, 1.0, -0.1), G(-0.17, 1.22, -0.1)]
eng.append(tube_along("exhaust", ex, 0.03, M["dark"], 10))
eng.append(cube("mount", (0.5, 0.6, 0.06), (0, -0.12, 0.05), M["dark"], 0.01))
eng.append(cyl("crank", 0.015, 0.22, (-0.3, 0.2, 0.15), M["steel"], "x", 8))
# Tiller: a long handle forward to the boatman
eng.append(tube_along("tiller", [G(0.25, 0.35, 0.1), G(0.3, 0.42, 0.6), G(0.32, 0.5, 1.15)], 0.022, M["dark"], 8))
eng.append(cyl("grip", 0.032, 0.18, (0.32, 0.5, 1.12), material("rubber", (0.02, 0.02, 0.02), 0.8), "z", 10))
engine_body = join(eng, "engine_body")

# Flywheel (spins about its local x): rim, hub and spokes
fw = [cyl("rim", 0.2, 0.06, (0, 0, 0), M["steel"], "x", 28)]
fw.append(cyl("hub", 0.05, 0.09, (0, 0, 0), M["dark"], "x", 12))
for k in range(5):
    a = k / 5 * math.tau
    fw.append(cube("spoke", (0.03, 0.03, 0.16), (0, math.cos(a) * 0.09, math.sin(a) * 0.09), M["dark"], 0))
    fw[-1].rotation_euler = (0, 0, 0)
flywheel = join(fw, "flywheel")

# Shaft along -z from its pivot, with a coupling and a skeg
shaft = join([cyl("shaft", 0.032, 2.5, (0, 0, -1.25), M["steel"], "z", 10),
              cyl("coupling", 0.05, 0.14, (0, 0, -0.05), M["dark"], "z", 12),
              cube("skeg", (0.012, 0.18, 0.25), (0, -0.09, -2.35), M["steel"], 0)], "shaft")

# Propeller: three twisted blades about the z axis
pr = [cyl("hubp", 0.045, 0.12, (0, 0, 0), M["brass"], "z", 14)]
for k in range(3):
    bm = bmesh.new()
    rows = []
    for i in range(7):
        r = 0.04 + i * 0.033
        w = 0.07 * math.sin(math.pi * (0.15 + 0.85 * i / 6)) + 0.015
        tw = 0.7 - i * 0.06
        rows.append([bm.verts.new((r, math.cos(tw) * s * w, math.sin(tw) * s * w)) for s in (-1, 1)])
    for i in range(6):
        bm.faces.new((rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]))
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(k / 3 * math.tau, 3, "Z"))
    # local frame here: x,y radial, z = shaft axis (game z) -> convert to Blender
    for v in bm.verts:
        v.co = G(v.co.x, v.co.y, v.co.z)
    ob = mesh_from_bmesh("blade", bm, M["brass"])
    so = ob.modifiers.new("so", "SOLIDIFY"); so.thickness = 0.008
    apply_mods(ob); shade_smooth(ob)
    pr.append(ob)
prop = join(pr, "prop")

# ---------------------------------------------------------------- Hurricane lantern (origin at its centre)
lp = [cyl("base", 0.075, 0.05, (0, -0.11, 0), M["dark"], "y", 18),
      cyl("glass", 0.06, 0.15, (0, -0.01, 0), M["glass"], "y", 18, 0.05),
      cyl("top", 0.07, 0.04, (0, 0.085, 0), M["dark"], "y", 18, 0.03),
      tube_along("handle", [G(math.cos(a) * 0.07, 0.11 + math.sin(a) * 0.08, 0) for a in [i / 10 * math.pi for i in range(11)]], 0.006, M["dark"], 5)]
for k in range(4):
    a = k / 4 * math.tau
    lp.append(tube_along("guard", [G(math.cos(a) * 0.075, -0.09, math.sin(a) * 0.075), G(math.cos(a) * 0.065, 0.07, math.sin(a) * 0.065)], 0.005, M["dark"], 4))
lantern = join(lp, "lantern")

print("tris", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (hull, canopy, engine_body, flywheel, shaft, prop, lantern)})
export("boat.glb", [hull, canopy, engine_body, flywheel, shaft, prop, lantern])
