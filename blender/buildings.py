"""Village house (tin-roofed and thatched versions) and the crocodile.

House: 7 m x 5 m mud-plastered walls on a raised plinth with a step, wooden door in a frame,
barred windows with shutters, a lean-to veranda on bamboo posts, fascia boards and a ridge cap.
The game scales it to each house's size. Origin at the centre of the floor; door faces -Y (game +Z).
Crocodile: rigid pieces (body, head, jaw, tail1, tail2) whose origins are the joints the game rotates.
"""
import math, os, sys, random
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, Matrix
from common import reset, material, mesh_from_bmesh, activate, apply_mods, shade_smooth, join, export, box_uv

def box(name, size, at, mat, uv=0.5, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=rot)
    bmesh.ops.translate(bm, verts=bm.verts, vec=at)
    ob = mesh_from_bmesh(name, bm, mat)
    box_uv(ob, uv)
    return ob

def house(kind):
    reset()
    W, D, H, P = 7.0, 5.0, 2.6, 0.5
    M = {
        "plaster": material("plaster", (0.35, 0.22, 0.12), 0.92),
        "plinth": material("mud", (0.12, 0.09, 0.06), 0.95),
        "wood": material("planks_light", (0.22, 0.15, 0.08), 0.8),
        "door": material("planks", (0.08, 0.05, 0.03), 0.8),
        "iron": material("dark_metal", (0.02, 0.02, 0.02), 0.5, 0.7),
        "window": material("window", (0.02, 0.015, 0.01), 0.6),
        "roof": material("tin" if kind == "tin" else "thatch", (0.3, 0.3, 0.3) if kind == "tin" else (0.3, 0.2, 0.08), 0.5, 0.8 if kind == "tin" else 0),
        "bamboo": material("bamboo", (0.35, 0.3, 0.1), 0.55),
    }
    parts = []
    parts.append(box("plinth", (W + 1.0, D + 1.6, P), (0, -0.3, P / 2 - 0.15), M["plinth"]))
    parts.append(box("step", (1.6, 0.5, 0.25), (0, -D / 2 - 1.35, 0.0), M["plinth"]))
    # Walls with openings: built from panels around the door and two windows on the front
    t = 0.22
    z0 = P - 0.15
    # back and sides
    parts.append(box("wb", (W, t, H), (0, D / 2 - t / 2, z0 + H / 2), M["plaster"]))
    for sx in (-1, 1):
        parts.append(box("ws", (t, D, H), (sx * (W / 2 - t / 2), 0, z0 + H / 2), M["plaster"]))
    # front: door 1.0 x 2.0 in the middle, windows 0.9 x 0.8 at x = +-2.1
    fy = -D / 2 + t / 2
    def front_panel(x0, x1, za, zb):
        parts.append(box("wf", (x1 - x0, t, zb - za), ((x0 + x1) / 2, fy, z0 + (za + zb) / 2), M["plaster"]))
    dw, dh, wx, ww, wz0, wz1 = 0.55, 2.0, 2.1, 0.45, 0.95, 1.75
    front_panel(-W / 2, -wx - ww, 0, H); front_panel(wx + ww, W / 2, 0, H)
    front_panel(-wx + ww, -dw, 0, H); front_panel(dw, wx - ww, 0, H)
    front_panel(-dw, dw, dh, H)
    for sx in (-1, 1):
        cx = sx * wx
        front_panel(cx - ww, cx + ww, 0, wz0); front_panel(cx - ww, cx + ww, wz1, H)
        # window: dark interior, frame, bars, open shutters
        parts.append(box("glass", (2 * ww, 0.04, wz1 - wz0), (cx, fy + 0.06, z0 + (wz0 + wz1) / 2), M["window"]))
        for (sx2, sz2, ax, az) in ((2 * ww + 0.12, 0.08, 0, wz0 - 0.04), (2 * ww + 0.12, 0.08, 0, wz1 + 0.04), (0.07, wz1 - wz0, -ww - 0.03, (wz0 + wz1) / 2), (0.07, wz1 - wz0, ww + 0.03, (wz0 + wz1) / 2)):
            parts.append(box("wframe", (sx2, t + 0.06, sz2), (cx + ax, fy, z0 + az), M["wood"]))
        for k in range(5):
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.012, radius2=0.012, depth=wz1 - wz0)
            bmesh.ops.translate(bm, verts=bm.verts, vec=(cx - ww + (k + 1) * 2 * ww / 6, fy - 0.05, z0 + (wz0 + wz1) / 2))
            parts.append(mesh_from_bmesh("bar", bm, M["iron"]))
        for s2 in (-1, 1):
            parts.append(box("shutter", (ww * 0.95, 0.04, wz1 - wz0), (cx + s2 * (ww + ww * 0.5), fy - 0.18, z0 + (wz0 + wz1) / 2), M["door"], 0.5,
                             Matrix.Rotation(s2 * 0.55, 3, "Z")))
    # door: frame and two leaves, one ajar
    parts.append(box("dframe_t", (2 * dw + 0.2, t + 0.08, 0.12), (0, fy, z0 + dh + 0.06), M["wood"]))
    for sx in (-1, 1):
        parts.append(box("dframe", (0.1, t + 0.08, dh), (sx * (dw + 0.05), fy, z0 + dh / 2), M["wood"]))
    parts.append(box("door_l", (dw, 0.05, dh - 0.04), (-dw / 2, fy - 0.02, z0 + dh / 2), M["door"]))
    parts.append(box("door_r", (dw, 0.05, dh - 0.04), (dw - 0.05 + math.cos(1.0) * dw / 2 - dw / 2 + 0.25, fy - 0.25, z0 + dh / 2), M["door"], 0.5, Matrix.Rotation(-1.0, 3, "Z")))
    parts.append(box("dark", (2 * dw - 0.05, 0.02, dh - 0.05), (0, fy + 0.09, z0 + dh / 2), M["window"]))
    # Gable roof
    pitch = 0.5 if kind == "tin" else 0.62
    rise = (D / 2 + 0.7) * math.tan(pitch)
    zt = z0 + H
    over = 0.7
    sl = (D / 2 + over) / math.cos(pitch)
    for sy in (-1, 1):
        th = 0.04 if kind == "tin" else 0.25
        ob = box("roof", (W + 1.2, sl + 0.05, th), (0, sy * (D / 2 + over) / 2, zt + rise / 2 - (over * math.tan(pitch)) / 2 + 0.05), M["roof"], 0.6,
                 Matrix.Rotation(-sy * pitch, 3, "X"))
        # roof UVs: along the slope (v) and across (u), sized for the corrugation/straw textures
        me = ob.data; uvl = me.uv_layers.active.data
        for poly in me.polygons:
            for li in poly.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co
                uvl[li].uv = (co.x * 0.45, (co.y * sy + co.z * 0.5) * 0.45)
        parts.append(ob)
    # gable triangles
    for sx in (-1, 1):
        bm = bmesh.new()
        a = bm.verts.new((sx * (W / 2 - 0.02), -D / 2, zt)); b = bm.verts.new((sx * (W / 2 - 0.02), D / 2, zt)); c = bm.verts.new((sx * (W / 2 - 0.02), 0, zt + rise * 0.82))
        bm.faces.new((a, b, c) if sx > 0 else (a, c, b))
        ob = mesh_from_bmesh("gable", bm, M["plaster"]); box_uv(ob, 0.5); parts.append(ob)
    if kind == "tin":
        parts.append(box("ridge", (W + 1.25, 0.3, 0.06), (0, 0, zt + rise - over * math.tan(pitch) / 2 + 0.11), M["roof"], 0.6))
        for sy in (-1, 1):
            parts.append(box("fascia", (W + 1.2, 0.03, 0.16), (0, sy * (D / 2 + over - 0.02), zt - over * math.tan(pitch) + 0.02), M["wood"]))
    # Veranda: lean-to over the front on bamboo posts
    vd = 1.6
    for x in (-W / 2 + 0.3, -1.0, 1.0, W / 2 - 0.3):
        bm = bmesh.new()
        ph = H - (0.53 if kind == "tin" else 0.62)  # stops just under the sloping veranda roof
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.06, radius2=0.055, depth=ph)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(x, -D / 2 - vd + 0.1, z0 + ph / 2))
        parts.append(mesh_from_bmesh("post", bm, M["bamboo"]))
    vp = 0.25
    parts.append(box("veranda", (W + 0.4, vd + 0.4, 0.04 if kind == "tin" else 0.18), (0, -D / 2 - vd / 2, z0 + H - 0.2 - vd / 2 * math.tan(vp) + 0.1), M["roof"], 0.6, Matrix.Rotation(vp, 3, "X")))
    for p in parts:
        shade_smooth(p, 30)
    ob = join(parts, f"house_{kind}")
    print(ob.name, sum(len(p.vertices) - 2 for p in ob.data.polygons), "tris")
    return ob

def croc():
    reset()
    rnd = random.Random(9)
    skin = material("croc", (0.07, 0.08, 0.04), 0.55)
    belly = material("croc_belly", (0.25, 0.24, 0.15), 0.6)
    eye = material("croc_eye", (0.32, 0.22, 0.03), 0.08)
    def skin_chain(name, pts, radii, mat, sub=2):
        bm = bmesh.new()
        vs = [bm.verts.new(Vector(p)) for p in pts]
        for a, b in zip(vs, vs[1:]):
            bm.edges.new((a, b))
        ob = mesh_from_bmesh(name, bm, mat)
        m = ob.modifiers.new("s", "SKIN")
        for i, r in enumerate(radii):
            ob.data.skin_vertices[0].data[i].radius = r
        ob.data.skin_vertices[0].data[0].use_root = True
        ob.modifiers.new("d", "SUBSURF").levels = sub
        apply_mods(ob)
        shade_smooth(ob)
        return ob
    def scutes(name, x0, x1, n, rows, z, mat, w=0.06):
        # Bony ridges: low four-sided keels, staggered, smaller toward the flanks
        out = []
        for i in range(n):
            x = x0 + (x1 - x0) * i / max(1, n - 1)
            for k, r in enumerate(rows):
                bm = bmesh.new()
                s = w * (1.0 if abs(r) < 0.2 else 0.7) * rnd.uniform(0.85, 1.1)
                bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=s * 0.62, radius2=s * 0.12, depth=s * 0.55)
                bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 4, 3, "Z"))
                bmesh.ops.scale(bm, vec=(0.85, 1.5, 1.0), verts=bm.verts)
                bmesh.ops.translate(bm, verts=bm.verts, vec=(r, x + (0.04 if k % 2 else 0.0), z(x) - s * 0.12))
                out.append(mesh_from_bmesh(name, bm, mat))
        return out
    def tube_uv(ob, along=0.6):
        """Cylindrical UVs about the long (Y) axis, belly shading in vertex colours."""
        me = ob.data
        uvl = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
        col = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
        for poly in me.polygons:
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index]
                co = ob.matrix_world @ v.co
                uvl.data[li].uv = (co.y / along, (math.atan2(co.z, co.x) / math.tau) % 1.0)
                nz = v.normal.z
                b = max(0.0, min(1.0, (-nz - 0.1) / 0.5))  # 1 under the belly
                col.data[li].color = (b, b, b, 1.0)
    # Game axes: forward +z → Blender -y. Body from y=+0.95 (hips) to y=-0.95 (shoulders)
    body = skin_chain("body", [(0, 0.95, 0), (0, 0.3, 0.02), (0, -0.4, 0.02), (0, -0.95, 0)], [(0.32, 0.18), (0.5, 0.26), (0.5, 0.26), (0.36, 0.2)], skin)
    parts = [body] + scutes("scute", 0.9, -0.85, 10, (-0.13, 0.13, -0.27, 0.27), lambda y: 0.21 - 0.03 * abs(y), skin)
    for sx in (-1, 1):
        for y0, fwd in ((-0.65, -1), (0.6, 1)):
            leg = skin_chain("leg", [(sx * 0.4, y0, -0.02), (sx * 0.7, y0 + fwd * 0.05, -0.12), (sx * 0.78, y0 - 0.12, -0.2)], [(0.1, 0.08), (0.07, 0.06), (0.05, 0.03)], skin, 1)
            parts.append(leg)
    body = join(parts, "croc_body")
    # Head (joint at the neck, y = -0.95): skull and upper jaw, eyes, nostrils, teeth
    hp = [skin_chain("skull", [(0, 0, 0.03), (0, -0.35, 0.05), (0, -0.85, 0.03), (0, -1.25, 0.02)], [(0.3, 0.16), (0.26, 0.15), (0.15, 0.08), (0.1, 0.06)], skin)]
    for sx in (-1, 1):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.055)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(sx * 0.13, -0.27, 0.2)); hp.append(mesh_from_bmesh("eye", bm, eye))
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.035)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(sx * 0.05, -1.2, 0.08)); hp.append(mesh_from_bmesh("nostril", bm, skin))
        for k in range(7):
            bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=0.016, radius2=0.0, depth=0.06)
            bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi, 3, "X"))
            bmesh.ops.translate(bm, verts=bm.verts, vec=(sx * (0.12 - k * 0.008), -0.45 - k * 0.11, -0.06)); hp.append(mesh_from_bmesh("tooth", bm, material("tooth", (0.7, 0.68, 0.6), 0.4)))
    head = join(hp, "croc_head")
    jaw = skin_chain("croc_jaw", [(0, -0.05, -0.05), (0, -0.6, -0.07), (0, -1.2, -0.06)], [(0.26, 0.07), (0.16, 0.05), (0.09, 0.04)], belly)
    tail1 = join([skin_chain("t1", [(0, 0, 0), (0, 0.6, 0.0), (0, 1.25, 0.0)], [(0.3, 0.17), (0.22, 0.14), (0.15, 0.11)], skin)] +
                 scutes("ts", 0.05, 1.2, 7, (-0.06, 0.06), lambda y: 0.16 - 0.04 * y, skin, 0.07), "croc_tail1")
    tail2 = join([skin_chain("t2", [(0, 0, 0), (0, 0.6, 0.0), (0, 1.15, 0.0)], [(0.14, 0.1), (0.08, 0.07), (0.02, 0.02)], skin)] +
                 scutes("ts2", 0.05, 0.9, 6, (0.0,), lambda y: 0.1 - 0.07 * y, skin, 0.06), "croc_tail2")
    for o in (body, head, jaw, tail1, tail2):
        tube_uv(o)
    for o in (body, head, jaw, tail1, tail2):
        print(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), "tris")
    return [body, head, jaw, tail1, tail2]

if __name__ == "__main__":
    a = house("tin"); export("house_tin.glb", [a])
    b = house("thatch"); export("house_thatch.glb", [b])
    export("croc.glb", croc())
