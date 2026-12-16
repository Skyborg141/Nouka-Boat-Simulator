"""Village animals for Nouka, modelled as smooth skinned-skin shapes (Skin modifier + Subsurf).

Each animal is a set of rigid pieces whose origins are the pivots the game animates,
written in game coordinates (x right, y up, z forward) and converted to Blender's Z-up:
  cow_torso, cow_head (neck pivot at 0, 1.25, 0.82), cow_leg_front / cow_leg_back (hip at y 0.82),
  cow_tail (pivot at 0, 1.25, -0.98); the same for goat_*; duck; egret_body, egret_neck (0, 0.8, 0.18).
Materials: coat (tinted per animal), dark (muzzle, hooves, tail switch), horn, eye, bill, leg.
Every piece gets cylindrical UVs along its length for the baked "fur" texture.
Run: python3 blender/animals.py
"""
import math, os, sys, random
import bpy, bmesh
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, material, mesh_from_bmesh, apply_mods, shade_smooth, join, export


def G(x, y, z):
    """Game coordinates → Blender."""
    return Vector((x, -z, y))


def chain(name, pts, radii, mat, sub=2):
    """A smooth tube through game-space points; radii are (half width, half height) per point."""
    bm = bmesh.new()
    vs = [bm.verts.new(G(*p)) for p in pts]
    for a, b in zip(vs, vs[1:]):
        bm.edges.new((a, b))
    ob = mesh_from_bmesh(name, bm, mat)
    ob.modifiers.new("s", "SKIN")
    for i, r in enumerate(radii):
        ob.data.skin_vertices[0].data[i].radius = r
    ob.data.skin_vertices[0].data[0].use_root = True
    ob.modifiers.new("d", "SUBSURF").levels = sub
    apply_mods(ob)
    shade_smooth(ob)
    return ob


def ball(name, c, r, mat, scale=(1, 1, 1), seg=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2 + 1), radius=r)
    bmesh.ops.scale(bm, vec=Vector((scale[0], scale[2], scale[1])), verts=bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts, vec=G(*c))
    ob = mesh_from_bmesh(name, bm, mat)
    shade_smooth(ob)
    return ob


def cone(name, base, tip, r0, r1, mat, seg=8):
    """A tapered cone from base to tip (game coordinates)."""
    a, b = G(*base), G(*tip)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=q.to_matrix())
    bmesh.ops.translate(bm, verts=bm.verts, vec=(a + b) / 2)
    ob = mesh_from_bmesh(name, bm, mat)
    shade_smooth(ob)
    return ob


def tube_uv(ob, along=0.5):
    """Cylindrical UVs about the piece's longest horizontal axis."""
    me = ob.data
    xs = [v.co for v in me.vertices]
    ext = [max(c[i] for c in xs) - min(c[i] for c in xs) for i in range(3)]
    ax = max(range(3), key=lambda i: ext[i])
    o1, o2 = [i for i in range(3) if i != ax]
    uvl = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (co[ax] / along, (math.atan2(co[o2], co[o1]) / math.tau) % 1.0)


def finish(parts, name):
    ob = join(parts, name) if len(parts) > 1 else parts[0]
    ob.name = name; ob.data.name = name
    tube_uv(ob)
    return ob


def bovid(prefix, goat=False):
    coat = material("coat", (0.8, 0.75, 0.68), 0.8)
    dark = material("dark", (0.1, 0.08, 0.07), 0.6)
    horn = material("horn", (0.6, 0.55, 0.45), 0.4)
    eye = material("eye", (0.02, 0.015, 0.01), 0.1)
    k = 0.8 if goat else 1.0
    # ---- Torso (rump at -z, chest at +z), hump for zebu cattle
    torso = [chain("torso", [(0, 1.12, -0.95), (0, 1.1, -0.45), (0, 1.06, 0.3), (0, 1.08, 0.82)],
                   [(0.27 * k, 0.33 * k), (0.37 * k, 0.43 * k), (0.38 * k, 0.45 * k), (0.28 * k, 0.4 * k)], coat)]
    if goat:
        torso.append(chain("rumpfur", [(0, 1.3, -0.85), (0, 1.33, -0.4)], [(0.12, 0.08), (0.1, 0.06)], coat, 1))
    else:
        torso.append(chain("hump", [(0, 1.38, 0.45), (0, 1.5, 0.62), (0, 1.42, 0.76)], [(0.13, 0.1), (0.17, 0.12), (0.12, 0.08)], coat))
        torso.append(chain("belly", [(0, 0.86, -0.3), (0, 0.84, 0.25)], [(0.25, 0.12), (0.26, 0.13)], coat, 1))
    torso = finish(torso, f"{prefix}_torso")
    # ---- Head and neck, in the neck pivot's space (pivot at 0, 1.25, 0.82)
    if goat:
        head = [chain("neck", [(0, -0.05, -0.08), (0, 0.12, 0.18), (0, 0.24, 0.32)], [(0.12, 0.16), (0.1, 0.13), (0.09, 0.11)], coat),
                chain("skull", [(0, 0.26, 0.3), (0, 0.18, 0.55), (0, 0.06, 0.74)], [(0.1, 0.12), (0.075, 0.1), (0.055, 0.06)], coat),
                ball("nose", (0, 0.05, 0.76), 0.05, dark, (1, 0.8, 1)),
                chain("beard", [(0, 0.0, 0.62), (0, -0.15, 0.6)], [(0.03, 0.03), (0.015, 0.015)], dark, 1)]
        for sx in (-1, 1):
            head.append(chain("ear", [(sx * 0.08, 0.28, 0.36), (sx * 0.2, 0.18, 0.4), (sx * 0.24, 0.04, 0.42)], [(0.06, 0.012), (0.065, 0.012), (0.035, 0.01)], coat, 1))
            head.append(cone("horn", (sx * 0.05, 0.36, 0.4), (sx * 0.1, 0.5, 0.24), 0.028, 0.006, horn))
            head.append(ball("eye", (sx * 0.085, 0.3, 0.5), 0.022, eye))
    else:
        head = [chain("neck", [(0, -0.05, -0.1), (0, 0.08, 0.16), (0, 0.16, 0.3)], [(0.22, 0.28), (0.17, 0.23), (0.15, 0.18)], coat),
                chain("dewlap", [(0, -0.28, -0.08), (0, -0.2, 0.1), (0, -0.06, 0.26)], [(0.05, 0.1), (0.05, 0.12), (0.04, 0.06)], coat, 1),
                chain("skull", [(0, 0.2, 0.32), (0, 0.12, 0.56), (0, 0.0, 0.76)], [(0.16, 0.17), (0.13, 0.14), (0.1, 0.09)], coat),
                ball("muzzle", (0, -0.02, 0.8), 0.1, dark, (1.05, 0.8, 0.9))]
        for sx in (-1, 1):
            head.append(chain("ear", [(sx * 0.12, 0.25, 0.4), (sx * 0.3, 0.2, 0.42)], [(0.05, 0.02), (0.07, 0.015)], coat, 1))
            head.append(cone("horn", (sx * 0.1, 0.32, 0.38), (sx * 0.2, 0.52, 0.33), 0.04, 0.01, horn))
            head.append(ball("eye", (sx * 0.135, 0.2, 0.52), 0.03, eye))
    head = finish(head, f"{prefix}_head")
    # ---- Legs, in hip space (hip at y = 0.82; ground at y = -0.82)
    lw = 0.75 if goat else 1.0
    def leg(name, hind):
        pts = [(0, 0.05, 0), (0, -0.3, -0.06 if hind else 0.02), (0, -0.55, 0.02 if hind else -0.01), (0, -0.76, 0.0)]
        rad = [(0.13 * lw, 0.17 * lw), (0.075 * lw, 0.09 * lw), (0.05 * lw, 0.055 * lw), (0.055 * lw, 0.055 * lw)]
        return finish([chain("leg", pts, rad, coat), cone("hoof", (0, -0.75, 0.01), (0, -0.82, 0.02), 0.06 * lw, 0.065 * lw, dark)], name)
    legs = [leg(f"{prefix}_leg_front", False), leg(f"{prefix}_leg_back", True)]
    # ---- Tail, in its pivot's space
    if goat:
        tail = finish([chain("tail", [(0, 0, 0), (0, 0.1, -0.08), (0, 0.16, -0.1)], [(0.04, 0.03), (0.035, 0.025), (0.02, 0.02)], coat, 1)], f"{prefix}_tail")
    else:
        tail = finish([chain("tail", [(0, 0, 0), (0, -0.4, -0.05), (0, -0.7, -0.04)], [(0.035, 0.035), (0.022, 0.022), (0.016, 0.016)], coat, 1),
                       ball("switch", (0, -0.8, -0.04), 0.06, dark, (1, 1.8, 1))], f"{prefix}_tail")
    return [torso, head, *legs, tail]


def duck():
    feather = material("feather", (0.95, 0.94, 0.9), 0.7)
    headm = material("duckhead", (0.95, 0.94, 0.9), 0.5)
    bill = material("bill", (0.9, 0.5, 0.08), 0.45)
    eye = material("eye", (0.02, 0.015, 0.01), 0.1)
    parts = [chain("dbody", [(0, 0.04, -0.3), (0, 0.06, -0.05), (0, 0.06, 0.15), (0, 0.08, 0.24)], [(0.04, 0.04), (0.16, 0.12), (0.17, 0.12), (0.1, 0.09)], feather),
             chain("dneck", [(0, 0.12, 0.2), (0, 0.22, 0.22), (0, 0.26, 0.25)], [(0.06, 0.06), (0.05, 0.05), (0.07, 0.07)], headm),
             chain("dhead", [(0, 0.27, 0.2), (0, 0.27, 0.3)], [(0.07, 0.07), (0.06, 0.06)], headm),
             chain("dbill", [(0, 0.25, 0.33), (0, 0.235, 0.43)], [(0.03, 0.012), (0.035, 0.01)], bill, 1),
             chain("dtail", [(0, 0.08, -0.28), (0, 0.14, -0.36)], [(0.04, 0.015), (0.02, 0.01)], feather, 1)]
    for sx in (-1, 1):
        parts.append(chain("wing", [(sx * 0.13, 0.1, 0.12), (sx * 0.15, 0.12, -0.12), (sx * 0.08, 0.13, -0.27)], [(0.03, 0.06), (0.03, 0.07), (0.02, 0.03)], feather, 1))
        parts.append(ball("eye", (sx * 0.05, 0.3, 0.3), 0.012, eye))
    return [finish(parts, "duck")]


def egret():
    white = material("egret_white", (0.95, 0.95, 0.93), 0.6)
    legm = material("egret_leg", (0.05, 0.05, 0.04), 0.5)
    beak = material("egret_beak", (0.85, 0.65, 0.1), 0.4)
    eye = material("eye", (0.02, 0.015, 0.01), 0.1)
    body = [chain("ebody", [(0, 0.55, -0.32), (0, 0.66, -0.05), (0, 0.76, 0.14)], [(0.03, 0.02), (0.11, 0.12), (0.07, 0.07)], white)]
    for sx in (-1, 1):
        body.append(chain("eleg", [(sx * 0.05, 0.62, 0), (sx * 0.05, 0.3, 0.02), (sx * 0.05, 0.0, 0.0)], [(0.012, 0.012), (0.01, 0.01), (0.01, 0.01)], legm, 1))
        body.append(chain("efoot", [(sx * 0.05, 0.005, -0.05), (sx * 0.05, 0.005, 0.1)], [(0.008, 0.005), (0.006, 0.004)], legm, 1))
    body = finish(body, "egret_body")
    neck = [chain("eneck", [(0, -0.02, -0.04), (0, 0.15, 0.06), (0, 0.3, 0.0), (0, 0.42, 0.06)], [(0.035, 0.04), (0.025, 0.03), (0.025, 0.025), (0.035, 0.035)], white),
            chain("ebeak", [(0, 0.42, 0.1), (0, 0.4, 0.28)], [(0.014, 0.016), (0.002, 0.003)], beak, 1)]
    for sx in (-1, 1):
        neck.append(ball("eye", (sx * 0.028, 0.44, 0.09), 0.009, eye))
    return [body, finish(neck, "egret_neck")]


if __name__ == "__main__":
    reset()
    objs = bovid("cow") + bovid("goat", goat=True) + duck() + egret()
    for o in objs:
        print(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), "tris")
    export("animals.glb", objs)
