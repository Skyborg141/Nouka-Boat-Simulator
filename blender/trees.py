"""Trees and plants: mango tree, coconut palm, bamboo clump and banana plant, plus the leaf-cluster
texture (rendered in Cycles with a transparent background) used on the mango and bamboo leaf cards.
Exports public/models/trees.glb (objects: mango_wood, mango_leaves, palm_wood, palm_leaves,
bamboo_wood, bamboo_leaves, banana) and public/tex/leaves.png.
"""
import math, os, sys, random
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, Matrix
from common import reset, material, mesh_from_bmesh, activate, apply_mods, shade_smooth, join, export
import numpy as np

TEX = os.path.join(os.path.dirname(__file__), "..", "public", "tex")

# ---------------------------------------------------------------- Leaf cluster texture
def render_leaves():
    reset()
    rnd = random.Random(5)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.samples = 16; sc.cycles.device = "CPU"
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.view_settings.view_transform = "Standard"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = 1.0; cam.location = (0.5, 0.5, 5)
    # Leaf material: emission (flat, unlit albedo) with midrib, veins and per-leaf tint from object colour
    m = bpy.data.materials.new("leaf"); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); em = nt.nodes.new("ShaderNodeEmission")
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])  # x across (0..1), y along (0..1)
    info = nt.nodes.new("ShaderNodeObjectInfo")
    # midrib: |x-0.5| small
    absx = nt.nodes.new("ShaderNodeMath"); absx.operation = "SUBTRACT"; nt.links.new(sep.outputs[0], absx.inputs[0]); absx.inputs[1].default_value = 0.5
    ab = nt.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; nt.links.new(absx.outputs[0], ab.inputs[0])
    rib = nt.nodes.new("ShaderNodeMapRange"); nt.links.new(ab.outputs[0], rib.inputs[0]); rib.inputs[1].default_value = 0.035; rib.inputs[2].default_value = 0.0
    # veins: sin((y*28 - |x|*18))
    vv = nt.nodes.new("ShaderNodeMath"); vv.operation = "MULTIPLY"; nt.links.new(ab.outputs[0], vv.inputs[0]); vv.inputs[1].default_value = -16
    vy = nt.nodes.new("ShaderNodeMath"); vy.operation = "MULTIPLY_ADD"; nt.links.new(sep.outputs[1], vy.inputs[0]); vy.inputs[1].default_value = 26; nt.links.new(vv.outputs[0], vy.inputs[2])
    vs = nt.nodes.new("ShaderNodeMath"); vs.operation = "SINE"; nt.links.new(vy.outputs[0], vs.inputs[0])
    vein = nt.nodes.new("ShaderNodeMapRange"); nt.links.new(vs.outputs[0], vein.inputs[0]); vein.inputs[1].default_value = 0.85; vein.inputs[2].default_value = 1.0; vein.inputs[4].default_value = 0.35
    # base colour: dark glossy mango green, lighter toward the tip, tinted per leaf by object colour
    ramp = nt.nodes.new("ShaderNodeValToRGB"); nt.links.new(sep.outputs[1], ramp.inputs[0])
    ramp.color_ramp.elements[0].color = (0.012, 0.035, 0.008, 1); ramp.color_ramp.elements[1].color = (0.04, 0.09, 0.018, 1)
    tint = nt.nodes.new("ShaderNodeMix"); tint.data_type = "RGBA"; tint.blend_type = "MULTIPLY"; tint.inputs[0].default_value = 1.0
    nt.links.new(ramp.outputs[0], tint.inputs[6]); nt.links.new(info.outputs["Color"], tint.inputs[7])
    lite = nt.nodes.new("ShaderNodeMix"); lite.data_type = "RGBA"; lite.inputs[7].default_value = (0.12, 0.2, 0.05, 1)
    mxr = nt.nodes.new("ShaderNodeMath"); mxr.operation = "MAXIMUM"; nt.links.new(rib.outputs[0], mxr.inputs[0]); nt.links.new(vein.outputs[0], mxr.inputs[1])
    nt.links.new(mxr.outputs[0], lite.inputs[0]); nt.links.new(tint.outputs[2], lite.inputs[6])
    nt.links.new(lite.outputs[2], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0])
    # Leaves: lanceolate outlines radiating from twigs
    def leaf(at, ang, length, width, z):
        bm = bmesh.new()
        n = 14
        left, right = [], []
        for i in range(n + 1):
            t = i / n
            w = width * math.sin(math.pi * t) ** 0.75 * (1 - 0.25 * t)
            left.append(bm.verts.new((-w, t * length, 0))); right.append(bm.verts.new((w, t * length, 0)))
        for i in range(n):
            bm.faces.new((left[i], right[i], right[i + 1], left[i + 1]))
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(ang, 3, "Z"))
        bmesh.ops.translate(bm, verts=bm.verts, vec=(at[0], at[1], z))
        ob = mesh_from_bmesh("leaf", bm, m)
        g = rnd.uniform(0.75, 1.25)
        ob.color = (g * rnd.uniform(0.85, 1.1), g, g * rnd.uniform(0.7, 1.0), 1)
        # generated coords span the bounding box; good enough for across/along
        return ob
    twigs = [((0.5, 0.06), 0.0), ((0.3, 0.2), 0.5), ((0.7, 0.18), -0.5)]
    zc = 0
    for (tx, ty), base in twigs:
        for k in range(7):
            ang = base + rnd.uniform(-1.0, 1.0)
            ln = rnd.uniform(0.26, 0.36)
            zc += 0.001
            leaf((tx + math.sin(-ang) * 0.02, ty), ang, ln, ln * 0.18, zc)
    for k in range(10):
        a = rnd.uniform(-1.6, 1.6); ln = rnd.uniform(0.22, 0.32)
        zc += 0.001
        leaf((rnd.uniform(0.2, 0.8), rnd.uniform(0.25, 0.7)), a, ln, ln * 0.18, zc)
    sc.render.filepath = os.path.join(TEX, "leaves.png")
    bpy.ops.render.render(write_still=True)
    print("rendered leaves.png")

# ---------------------------------------------------------------- Geometry helpers (Blender coords, Z up)
def tube(bm, pts, radii, seg=8, uvs=None, ring_bumps=0.0):
    rings = []
    for i, p in enumerate(pts):
        p = Vector(p)
        d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0))
        u = d.cross(up).normalized(); v = d.cross(u).normalized()
        r = radii[i] * (1 + ring_bumps * (0.5 + 0.5 * math.cos(i * math.pi)))
        rings.append([bm.verts.new(p + (u * math.cos(a) + v * math.sin(a)) * r) for a in [s / seg * math.tau for s in range(seg)]])
    for i in range(len(rings) - 1):
        for s in range(seg):
            bm.faces.new((rings[i][s], rings[i][(s + 1) % seg], rings[i + 1][(s + 1) % seg], rings[i + 1][s]))

def bark_uv(ob, around=1.0, up=0.5):
    """Cylindrical UVs around each branch (approximate, by vertex direction from local axis)."""
    me = ob.data
    uvl = me.uv_layers.new()
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = ((math.atan2(co.y, co.x) / math.tau + 0.5) * around, co.z * up)

def cards(bm, uvl, centre_fn, n, size, rnd, normal_from, tilt=0.6):
    """Leaf cards: quads with the leaf texture, normals bent outward from the canopy centre."""
    out = []
    for k in range(n):
        c = centre_fn(k)
        a = rnd.uniform(0, math.tau)
        d = Vector((math.cos(a), math.sin(a), rnd.uniform(-tilt, tilt))).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else Vector((1, 0, 0))
        v = u.cross(d).normalized()
        rot = Matrix.Rotation(rnd.uniform(0, math.tau), 3, d)
        u, v = rot @ u, rot @ v
        s = size * rnd.uniform(0.75, 1.25)
        corners = [c - u * s / 2 - v * s / 2, c + u * s / 2 - v * s / 2, c + u * s / 2 + v * s / 2, c - u * s / 2 + v * s / 2]
        f = bm.faces.new([bm.verts.new(p) for p in corners])
        for lp, uvc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            lp[uvl].uv = uvc
        out.append((f, c))
    return out

def set_card_normals(ob, centre, up_bias=0.5):
    me = ob.data
    ns = []
    for loop in me.loops:
        p = me.vertices[loop.vertex_index].co
        n = (p - Vector(centre)); n.z += up_bias * n.length
        ns.append(n.normalized())
    me.normals_split_custom_set(ns)

# ---------------------------------------------------------------- Mango tree
def mango(seed=1):
    rnd = random.Random(seed)
    bm = bmesh.new()
    tips = []
    def branch(p, d, length, r, depth):
        n = 6
        pts, rad = [], []
        for i in range(n + 1):
            t = i / n
            q = Vector(p) + d * length * t
            q += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * 0.05 * length * math.sin(math.pi * t)
            pts.append(q); rad.append(r * (1 - 0.45 * t))
        tube(bm, pts, rad, 8 if depth < 2 else 6)
        end = pts[-1]
        if depth >= 3:
            tips.append(end)
            return
        kids = 3 if depth == 0 else rnd.choice((2, 3))
        for k in range(kids):
            a = k / kids * math.tau + rnd.uniform(-0.4, 0.4)
            spread = (0.75 if depth == 0 else 0.6) + rnd.uniform(-0.15, 0.15)
            nd = (d * math.cos(spread) + Vector((math.cos(a), math.sin(a), 0)) * math.sin(spread)).normalized()
            branch(end, nd, length * rnd.uniform(0.6, 0.75), r * 0.62, depth + 1)
        if depth >= 1:
            tips.append(end)
    branch((0, 0, -0.3), Vector((0.05, 0, 1)).normalized(), 3.0, 0.24, 0)
    # buttress flare at the base
    wood = mesh_from_bmesh("mango_wood", bm, material("bark", (0.06, 0.05, 0.04), 0.9))
    bark_uv(wood, 2.0, 0.8)
    shade_smooth(wood)
    # Canopy: leaf cards around the branch tips, filling a dome
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    cen = sum(tips, Vector()) / len(tips)
    def at(k):
        t = tips[k % len(tips)]
        return t + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.6, 0.8))) * 1.1
    cards(bm, uvl, at, 230, 1.5, rnd, cen)
    leaves = mesh_from_bmesh("mango_leaves", bm, material("leaves", (0.05, 0.12, 0.02), 0.7))
    set_card_normals(leaves, cen + Vector((0, 0, -1.5)))
    print("mango canopy centre", cen, "tips", len(tips))
    return wood, leaves

# ---------------------------------------------------------------- Coconut palm
def palm(seed=2):
    rnd = random.Random(seed)
    bm = bmesh.new()
    H = 10.0
    lean = Vector((rnd.uniform(0.6, 1.2), rnd.uniform(-0.3, 0.3), 0))
    pts, rad = [], []
    for i in range(41):
        t = i / 40
        pts.append(Vector((0, 0, -0.3 + H * t)) + lean * (t ** 2))
        rad.append(0.2 - 0.06 * t + (0.08 if i == 0 else 0))
    tube(bm, pts, rad, 10, ring_bumps=0.05)
    top = pts[-1]
    trunk = mesh_from_bmesh("palm_wood", bm, material("palm_trunk", (0.12, 0.1, 0.08), 0.9))
    bark_uv(trunk, 1.0, 2.5)
    shade_smooth(trunk)
    # Crown: coconuts, frond stalks (rachis) and leaflets — real geometry, vertex coloured
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    def paint(faces, c):
        for f in faces:
            for lp in f.loops:
                lp[col] = (*c, 1)
    for k in range(7):
        a = k / 7 * math.tau
        nut = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.13)
        bmesh.ops.translate(bm, verts=nut["verts"], vec=top + Vector((math.cos(a) * 0.22, math.sin(a) * 0.22, -0.35)))
        paint({f for v in nut["verts"] for f in v.link_faces}, (0.12, 0.09, 0.02))
    NF = 17
    for f in range(NF):
        a = f / NF * math.tau + rnd.uniform(-0.15, 0.15)
        rise = rnd.uniform(0.15, 0.9) if f % 3 else rnd.uniform(0.9, 1.3)
        Lf = rnd.uniform(3.6, 4.6)
        dirh = Vector((math.cos(a), math.sin(a), 0))
        # rachis arcs up then droops
        spine = []
        for i in range(16):
            t = i / 15
            spine.append(top + dirh * Lf * t + Vector((0, 0, Lf * (0.45 * rise * t - 0.75 * t * t))))
        faces_before = set(bm.faces)
        tube(bm, spine, [0.035 * (1 - 0.8 * i / 15) for i in range(16)], 5)
        paint(set(bm.faces) - faces_before, (0.18, 0.16, 0.05))
        # leaflets in pairs
        for i in range(2, 15):
            t = i / 15
            p = spine[i]
            dd = (spine[i + 1] - spine[i - 1]).normalized()
            side = dd.cross(Vector((0, 0, 1))).normalized()
            ll = 0.95 * math.sin(math.pi * (0.1 + 0.85 * t)) + 0.2
            for sgn in (-1, 1):
                for sub in (0.0, 0.5):
                    q = p + dd * sub * 0.14
                    tipv = q + side * sgn * ll + Vector((0, 0, -0.35 * ll)) + dd * 0.25 * ll
                    w = 0.035
                    v1 = bm.verts.new(q - dd * w); v2 = bm.verts.new(q + dd * w)
                    v3 = bm.verts.new(tipv + dd * w * 0.3); v4 = bm.verts.new(tipv)
                    fc = bm.faces.new((v1, v2, v3, v4))
                    g = rnd.uniform(0.8, 1.15)
                    dry = 1 if rnd.random() > 0.06 else 0
                    paint([fc], (0.05 * g, 0.12 * g, 0.02) if dry else (0.25, 0.2, 0.08))
    crown = mesh_from_bmesh("palm_leaves", bm, material("frond", (1, 1, 1), 0.7))
    shade_smooth(crown)
    return trunk, crown

# ---------------------------------------------------------------- Bamboo clump
def bamboo(seed=3):
    rnd = random.Random(seed)
    bm = bmesh.new()
    tops = []
    for c in range(15):
        a = rnd.uniform(0, math.tau); r0 = rnd.uniform(0, 0.8)
        base = Vector((math.cos(a) * r0, math.sin(a) * r0, -0.2))
        h = rnd.uniform(8, 12)
        lean = Vector((math.cos(a), math.sin(a), 0)) * rnd.uniform(0.6, 2.0)
        pts, rad = [], []
        for i in range(25):
            t = i / 24
            pts.append(base + Vector((0, 0, h * t)) + lean * t * t)
            rad.append(0.055 * (1 - 0.5 * t))
        tube(bm, pts, rad, 7, ring_bumps=0.12)
        for i in range(10, 25, 2):
            tops.append(pts[i])
    wood = mesh_from_bmesh("bamboo_wood", bm, material("bamboo_culm", (0.25, 0.3, 0.08), 0.5))
    bark_uv(wood, 1.0, 1.0)
    shade_smooth(wood)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    cen = sum(tops, Vector()) / len(tops)
    cards(bm, uvl, lambda k: tops[k % len(tops)] + Vector((rnd.uniform(-0.9, 0.9), rnd.uniform(-0.9, 0.9), rnd.uniform(-0.5, 0.5))), 330, 0.75, rnd, cen, 0.9)
    leaves = mesh_from_bmesh("bamboo_leaves", bm, material("bamboo_leaves", (0.1, 0.16, 0.03), 0.7))
    set_card_normals(leaves, cen + Vector((0, 0, -3)))
    return wood, leaves

# ---------------------------------------------------------------- Banana plant
def banana(seed=4):
    rnd = random.Random(seed)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    before = set(bm.faces)
    tube(bm, [Vector((0, 0, -0.2 + 2.6 * t / 6)) for t in range(7)], [0.13 - 0.04 * t / 6 for t in range(7)], 10)
    for f in set(bm.faces) - before:
        for lp in f.loops: lp[col] = (0.12, 0.16, 0.05, 1)
    for k in range(8):
        a = k / 8 * math.tau + rnd.uniform(-0.2, 0.2)
        d = Vector((math.cos(a), math.sin(a), 0))
        base = Vector((0, 0, 2.2 + rnd.uniform(-0.2, 0.3)))
        L = rnd.uniform(1.8, 2.6)
        rows = []
        for i in range(13):
            t = i / 12
            c = base + d * L * t + Vector((0, 0, L * (0.9 * t - 0.9 * t * t) - (0.4 if k % 3 == 0 else 0) * t))
            w = 0.32 * math.sin(math.pi * min(1, t * 1.1)) ** 0.6
            side = d.cross(Vector((0, 0, 1)))
            tear = 1.0 if (i % 3 or rnd.random() < 0.5) else 0.0
            rows.append([bm.verts.new(c + side * w * (0.95 if s > 0 else 1) * s + Vector((0, 0, -0.06 * abs(s)))) for s in (-1, 0, 1)])
        for i in range(12):
            for j in range(2):
                f = bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
                g = rnd.uniform(0.85, 1.15)
                for lp in f.loops:
                    lp[col] = (0.07 * g, 0.16 * g, 0.03, 1) if k % 4 else (0.2, 0.18, 0.07, 1)
    ob = mesh_from_bmesh("banana", bm, material("banana_leaf", (1, 1, 1), 0.6))
    shade_smooth(ob)
    return ob

if __name__ == "__main__":
    render_leaves()
    reset()
    objs = [*mango(), *palm(), *bamboo(), banana()]
    for o in objs:
        print(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), "tris")
    export("trees.glb", objs)
