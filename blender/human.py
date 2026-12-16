"""A rigged human for every person in the game: villagers, the boatman, police, gangsters.

One body with a skeleton, plus clothing pieces skinned to the same skeleton (shirt, long shirt,
lungi, saree, trousers, police vest, caps and hats). The game clones it per person, shows the
pieces that person wears and tints them. Hand props (rifle, rod, broom, grenade) are separate.
Facing -Y in Blender (+Z in the game), feet at 0, 1.66 m tall.
"""
import math, os, sys, random
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector
from common import reset, material, mesh_from_bmesh, activate, apply_mods, shade_smooth, join, export, box_uv

random.seed(7)
reset()

M = {
    "skin": material("skin", (0.42, 0.24, 0.15), 0.55),
    "hair": material("hair", (0.012, 0.01, 0.009), 0.45),
    "eye": material("eye", (0.8, 0.78, 0.74), 0.2),
    "iris": material("iris", (0.02, 0.012, 0.008), 0.15),
    "lips": material("lips", (0.25, 0.1, 0.08), 0.5),
}

# ---------------------------------------------------------------- Skeleton points
J = {
    "pelvis": (0, 0, 0.93), "waist": (0, 0.005, 1.06), "chest": (0, 0, 1.24), "shc": (0, 0.005, 1.37), "neck": (0, 0.01, 1.47),
}
for s, sx in (("L", 1), ("R", -1)):
    J.update({
        f"sh_{s}": (0.175 * sx, 0.0, 1.375), f"el_{s}": (0.235 * sx, 0.025, 1.11), f"wr_{s}": (0.265 * sx, 0.0, 0.875), f"hd_{s}": (0.275 * sx, -0.015, 0.79),
        f"hip_{s}": (0.09 * sx, 0.0, 0.9), f"kn_{s}": (0.1 * sx, -0.02, 0.495), f"an_{s}": (0.1 * sx, 0.025, 0.085), f"toe_{s}": (0.105 * sx, -0.125, 0.025),
    })
RAD = {"pelvis": (0.155, 0.105), "waist": (0.13, 0.092), "chest": (0.16, 0.105), "shc": (0.12, 0.085), "neck": (0.052, 0.05)}
for s in "LR":
    RAD.update({f"sh_{s}": (0.054, 0.055), f"el_{s}": (0.04, 0.04), f"wr_{s}": (0.029, 0.024), f"hd_{s}": (0.034, 0.016),
                f"hip_{s}": (0.085, 0.088), f"kn_{s}": (0.052, 0.054), f"an_{s}": (0.034, 0.036), f"toe_{s}": (0.038, 0.016)})
EDGES = [("pelvis", "waist"), ("waist", "chest"), ("chest", "shc"), ("shc", "neck")]
for s in "LR":
    EDGES += [("shc", f"sh_{s}"), (f"sh_{s}", f"el_{s}"), (f"el_{s}", f"wr_{s}"), (f"wr_{s}", f"hd_{s}"),
              ("pelvis", f"hip_{s}"), (f"hip_{s}", f"kn_{s}"), (f"kn_{s}", f"an_{s}"), (f"an_{s}", f"toe_{s}")]

# ---------------------------------------------------------------- Body (skin modifier on the skeleton)
bm = bmesh.new()
V = {k: bm.verts.new(Vector(p)) for k, p in J.items()}
for a, b in EDGES:
    bm.edges.new((V[a], V[b]))
order = list(J.keys())
body = mesh_from_bmesh("body", bm, M["skin"])
skin_mod = body.modifiers.new("skin", "SKIN")
skin_mod.branch_smoothing = 0.6
sv = body.data.skin_vertices[0].data
for i, k in enumerate(order):
    sv[i].radius = RAD[k]
    sv[i].use_root = k == "pelvis"
sub = body.modifiers.new("sub", "SUBSURF")
sub.levels = 2
apply_mods(body)
# Sculpt a little shape in: chest and shoulder-blades, calves, buttocks
for v in body.data.vertices:
    x, y, z = v.co
    if 1.15 < z < 1.36 and abs(x) < 0.15 and y < 0:      # chest forward
        v.co.y -= 0.012 * math.sin((z - 1.15) / 0.21 * math.pi)
    if 0.85 < z < 1.0 and y > 0.03 and abs(x) < 0.16:     # buttocks
        v.co.y += 0.018 * math.sin((z - 0.85) / 0.15 * math.pi)
    if 0.2 < z < 0.45 and y > 0.0 and abs(abs(x) - 0.1) < 0.06:  # calves
        v.co.y += 0.012 * math.sin((z - 0.2) / 0.25 * math.pi)
shade_smooth(body)

# ---------------------------------------------------------------- Head
def head_parts():
    parts = []
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=20, radius=0.1)
    for v in bm.verts:
        x, y, z = v.co
        k = (z + 0.1) / 0.2                     # 0 chin .. 1 crown
        x *= 0.86 * (0.78 + 0.22 * k)           # narrower jaw
        y *= 1.0 * (0.9 + 0.1 * k)
        z *= 1.17
        if y < 0 and z < -0.02:                  # chin and jaw forward
            y -= 0.012 * (1 - k)
        if y < -0.06 and -0.01 < z < 0.04:       # brow / cheekbones
            y -= 0.006
        v.co = Vector((x, y, z + 1.585))
    parts.append(mesh_from_bmesh("head", bm, M["skin"]))
    # Nose
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.018, radius2=0.004, depth=0.045)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.9, v.co.y, v.co.z))
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(math.radians(-62), 3, "X"))
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, -0.098, 1.585))
    parts.append(mesh_from_bmesh("nose", bm, M["skin"]))
    # Ears
    for sx in (1, -1):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.028)
        for v in bm.verts:
            v.co = Vector((v.co.x * 0.35 + sx * 0.088, v.co.y * 0.7 + 0.005, v.co.z * 1.1 + 1.59))
        parts.append(mesh_from_bmesh("ear", bm, M["skin"]))
    # Eyes, lips
    for sx in (1, -1):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.0135)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(sx * 0.034, -0.082, 1.606))
        parts.append(mesh_from_bmesh("eye", bm, M["eye"]))
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.0075)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(sx * 0.034, -0.0935, 1.606))
        parts.append(mesh_from_bmesh("iris", bm, M["iris"]))
        # brow ridge
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector((v.co.x * 0.032 + sx * 0.034, v.co.y * 0.01 - 0.094, v.co.z * 0.006 + 1.627))
        parts.append(mesh_from_bmesh("brow", bm, M["hair"]))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=6, radius=0.02)
    for v in bm.verts:
        v.co = Vector((v.co.x * 1.1, v.co.y * 0.35 - 0.093, v.co.z * 0.22 + 1.535))
    parts.append(mesh_from_bmesh("lips", bm, M["lips"]))
    return parts

head = head_parts()
for p in head:
    shade_smooth(p)
body = join([body] + head, "body")

# ---------------------------------------------------------------- Hair styles (separate, so men and women differ)
def hair_cap(name, back_z, front_z, scale=1.06, bun=False, long=False):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=16, radius=0.1)
    dead = []
    for v in bm.verts:
        x, y, z = v.co
        cut = front_z + (back_z - front_z) * (y + 0.1) / 0.2
        if z < cut:
            dead.append(v)
        v.co = Vector((x * 0.86 * scale, y * scale * 1.02 + 0.004, z * 1.17 * scale + 1.592))
    bmesh.ops.delete(bm, geom=dead, context="VERTS")
    ob = mesh_from_bmesh(name, bm, M["hair"])
    parts = [ob]
    if bun:
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.045)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0.1, 1.6))
        parts.append(mesh_from_bmesh(name + "b", bm, M["hair"]))
    if long:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector((v.co.x * 0.15, v.co.y * 0.05 + 0.085, v.co.z * 0.2 + 1.47))
        parts.append(mesh_from_bmesh(name + "l", bm, M["hair"]))
    for p in parts:
        shade_smooth(p)
    return join(parts, name) if len(parts) > 1 else ob

hair_m = hair_cap("hair_short", 0.0, 0.055)
hair_f = hair_cap("hair_long", -0.02, 0.06, 1.07, bun=True)

# ---------------------------------------------------------------- Clothing
def region_copy(name, mat, keep, push):
    """Copy the body where keep(x, y, z) holds, pushed out along the normals (cloth thickness)."""
    src = body.data
    bm = bmesh.new()
    bm.from_mesh(src)
    bm.normal_update()
    global _cur_y
    dead = []
    for v in bm.verts:
        _cur_y = v.co.y
        if not keep(*v.co):
            dead.append(v)
    # Drop face parts / non-skin
    bmesh.ops.delete(bm, geom=dead, context="VERTS")
    for v in bm.verts:
        v.co += v.normal * push
    ob = mesh_from_bmesh(name, bm)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    shade_smooth(ob)
    return ob

cloth = lambda n, c: material(n, c, 0.9)
M["top"] = cloth("cloth_top", (0.6, 0.6, 0.6))
M["bottom"] = cloth("cloth_bottom", (0.3, 0.3, 0.35))
M["saree"] = cloth("cloth_saree", (0.6, 0.1, 0.12))
M["vest"] = material("vest", (0.02, 0.022, 0.025), 0.75)
M["cap"] = material("cap", (0.02, 0.04, 0.12), 0.7)
M["straw"] = material("straw_hat", (0.45, 0.33, 0.14), 0.9)
M["band"] = material("headband", (0.5, 0.02, 0.02), 0.8)
M["sandal"] = material("sandal", (0.05, 0.035, 0.025), 0.8)
M["belt"] = material("belt", (0.03, 0.02, 0.015), 0.5)

# Which limb is a point nearest to? (so the clothing cuts follow the body, not a box)
def _seg_d(p, a, b):
    a, b, p = Vector(a), Vector(b), Vector(p)
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (a + ab * t - p).length
ARM_SEGS = [(J[f"sh_{s}"], J[f"el_{s}"]) for s in "LR"] + [(J[f"el_{s}"], J[f"wr_{s}"]) for s in "LR"] + [(J[f"wr_{s}"], J[f"hd_{s}"]) for s in "LR"]
CORE_SEGS = [(J[a], J[b]) for a, b in EDGES if not (a.startswith(("sh_", "el_", "wr_")) or b.startswith(("el_", "wr_", "hd_")))]
def is_arm(x, z, y=0.0):
    p = (x, y, z)
    return min(_seg_d(p, a, b) for a, b in ARM_SEGS) < min(_seg_d(p, a, b) for a, b in CORE_SEGS)
_cur_y = 0.0
_arm = is_arm
is_arm = lambda x, z: _arm(x, z, _cur_y)
torso = lambda x, y, z: abs(x) < 0.2 and 0.97 < z < 1.445
shirt = region_copy("shirt", M["top"], lambda x, y, z: (torso(x, y, z) and not (is_arm(x, z) and z < 1.25)) or (is_arm(x, z) and z > 1.1), 0.011)
kurta = region_copy("kurta", M["top"], lambda x, y, z: (abs(x) < 0.2 and 0.82 < z < 1.445 and not is_arm(x, z)) or (is_arm(x, z) and z > 0.9), 0.013)
uniform = region_copy("uniform", M["top"], lambda x, y, z: (torso(x, y, z) and not (is_arm(x, z) and z < 1.25)) or (is_arm(x, z) and z > 0.92), 0.012)
trousers = region_copy("trousers", M["bottom"], lambda x, y, z: not is_arm(x, z) and 0.085 < z < 1.02, 0.012)
vest = region_copy("vest", M["vest"], lambda x, y, z: abs(x) < 0.165 and 1.0 < z < 1.4 and not is_arm(x, z), 0.032)
blouse = region_copy("blouse", M["top"], lambda x, y, z: (abs(x) < 0.2 and 1.12 < z < 1.445 and not (is_arm(x, z) and z < 1.25)) or (is_arm(x, z) and z > 1.2), 0.01)

def skirt(name, mat, top_z, bot_z, r_top, r_bot, folds=0.01):
    """Lungi / saree: a wrapped tube from the waist down."""
    bm = bmesh.new()
    rings, seg = 14, 40
    rows = []
    for j in range(rings + 1):
        t = j / rings
        z = top_z + (bot_z - top_z) * t
        rx = r_top[0] + (r_bot[0] - r_top[0]) * t ** 0.8
        ry = r_top[1] + (r_bot[1] - r_top[1]) * t ** 0.8
        row = []
        for i in range(seg):
            a = i / seg * math.tau
            f = 1 + folds * math.sin(a * 9 + t * 3) * t
            row.append(bm.verts.new((math.cos(a) * rx * f, math.sin(a) * ry * f + 0.005, z)))
        rows.append(row)
    for j in range(rings):
        for i in range(seg):
            a, b = rows[j][i], rows[j][(i + 1) % seg]
            c, d = rows[j + 1][(i + 1) % seg], rows[j + 1][i]
            bm.faces.new((a, b, c, d))
    ob = mesh_from_bmesh(name, bm, mat)
    sol = ob.modifiers.new("s", "SOLIDIFY"); sol.thickness = 0.006
    apply_mods(ob)
    shade_smooth(ob)
    return ob

lungi = skirt("lungi", M["bottom"], 1.0, 0.12, (0.148, 0.108), (0.2, 0.15))
saree = skirt("saree", M["saree"], 1.02, 0.04, (0.148, 0.108), (0.215, 0.17))
# The saree's loose end (pallu) over the left shoulder: a strip shrink-wrapped onto the body
bm = bmesh.new()
pts = [(-0.12, -0.11, 0.98), (-0.02, -0.12, 1.12), (0.08, -0.11, 1.28), (0.15, -0.06, 1.4), (0.17, 0.05, 1.42), (0.13, 0.11, 1.25), (0.1, 0.12, 1.0)]
rows = []
for k, p in enumerate(pts):
    w = 0.24
    rows.append([bm.verts.new((p[0] - w * 0.6, p[1], p[2] - w * 0.5)), bm.verts.new((p[0] + w * 0.4, p[1], p[2] + w * 0.25))])
for k in range(len(rows) - 1):
    bm.faces.new((rows[k][0], rows[k][1], rows[k + 1][1], rows[k + 1][0]))
pallu = mesh_from_bmesh("pallu", bm, M["saree"])
sd = pallu.modifiers.new("sd", "SUBSURF"); sd.levels = 3; sd.subdivision_type = "SIMPLE"
sw = pallu.modifiers.new("sw", "SHRINKWRAP"); sw.target = body; sw.offset = 0.022
so = pallu.modifiers.new("so", "SOLIDIFY"); so.thickness = 0.005
apply_mods(pallu); shade_smooth(pallu)
saree = join([saree, pallu], "saree")

# Waist knot of the lungi, belts
def torus(name, mat, z, R, r, sx=1.0, sy=0.72, y=0.0):
    bm = bmesh.new()
    seg, ring = 32, 8
    rows = []
    for i in range(seg):
        a = i / seg * math.tau
        row = []
        for j in range(ring):
            b = j / ring * math.tau
            rr = R + r * math.cos(b)
            row.append(bm.verts.new((math.cos(a) * rr * sx, math.sin(a) * rr * sy + y, z + r * math.sin(b))))
        rows.append(row)
    for i in range(seg):
        for j in range(ring):
            a, b = rows[i][j], rows[(i + 1) % seg][j]
            c, d = rows[(i + 1) % seg][(j + 1) % ring], rows[i][(j + 1) % ring]
            bm.faces.new((a, b, c, d))
    ob = mesh_from_bmesh(name, bm, mat)
    shade_smooth(ob)
    return ob

lungi = join([lungi, torus("knot", M["bottom"], 0.995, 0.148, 0.012, 1.0, 0.73)], "lungi")
trousers = join([trousers, torus("belt", M["belt"], 0.99, 0.148, 0.011, 1.0, 0.7)], "trousers")
gamchha = torus("gamchha", material("gamchha", (0.5, 0.06, 0.04), 0.9), 1.43, 0.085, 0.018, 1.0, 0.9, 0.0)

# Head wear (rigid, follow the head bone)
def cap():
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.098, radius2=0.112, depth=0.09)
    for v in bm.verts:
        v.co.y *= 1.08
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0.008, 1.672))
    top = mesh_from_bmesh("cap_top", bm, M["cap"])
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.08, radius2=0.08, depth=0.008)
    for v in bm.verts:
        v.co = Vector((v.co.x, v.co.y * 0.75 - 0.1, v.co.z + 1.635))
    visor = mesh_from_bmesh("visor", bm, material("visor", (0.005, 0.005, 0.006), 0.25))
    ob = join([top, visor], "cap")
    shade_smooth(ob, 40)
    return ob

def straw_hat():
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=32, radius1=0.3, radius2=0.012, depth=0.17)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0.0, 1.745))
    ob = mesh_from_bmesh("hat", bm, M["straw"])
    so = ob.modifiers.new("so", "SOLIDIFY"); so.thickness = 0.008
    apply_mods(ob); shade_smooth(ob)
    return ob

cap_ob = cap()
hat_ob = straw_hat()
band = torus("headband", M["band"], 1.645, 0.093, 0.012, 0.88, 1.0, 0.004)

# Sandals
parts = []
for sx in (1, -1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.085 + sx * 0.102, v.co.y * 0.25 - 0.045, v.co.z * 0.018 + 0.006))
    parts.append(mesh_from_bmesh("sandal", bm, M["sandal"]))
sandals = join(parts, "sandals")

# ---------------------------------------------------------------- Armature
arm_data = bpy.data.armatures.new("rig")
rig = bpy.data.objects.new("rig", arm_data)
bpy.context.collection.objects.link(rig)
activate(rig)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_data.edit_bones
def bone(name, a, b, parent=None):
    bn = eb.new(name)
    bn.head = Vector(a); bn.tail = Vector(b)
    if parent:
        bn.parent = eb[parent]
        bn.use_connect = False
    bn.align_roll(Vector((0, -1, 0)))
    return bn
bone("hips", (0, 0, 0.93), (0, 0, 1.06))
bone("spine", (0, 0, 1.06), (0, 0, 1.24), "hips")
bone("chest", (0, 0, 1.24), (0, 0, 1.4), "spine")
bone("neck", (0, 0.005, 1.4), (0, 0.005, 1.5), "chest")
bone("head", (0, 0.005, 1.5), (0, 0.005, 1.72), "neck")
for s in "LR":
    bone(f"upperarm_{s}", J[f"sh_{s}"], J[f"el_{s}"], "chest")
    bone(f"forearm_{s}", J[f"el_{s}"], J[f"wr_{s}"], f"upperarm_{s}")
    bone(f"hand_{s}", J[f"wr_{s}"], J[f"hd_{s}"], f"forearm_{s}")
    bone(f"thigh_{s}", J[f"hip_{s}"], J[f"kn_{s}"], "hips")
    bone(f"shin_{s}", J[f"kn_{s}"], J[f"an_{s}"], f"thigh_{s}")
    bone(f"foot_{s}", J[f"an_{s}"], J[f"toe_{s}"], f"shin_{s}")
bpy.ops.object.mode_set(mode="OBJECT")

# Body: automatic weights; everything soft gets weights copied from the body
activate(body, [rig])
bpy.context.view_layer.objects.active = rig
body.select_set(True)
bpy.ops.object.parent_set(type="ARMATURE_AUTO")

def skin_to_body(ob):
    for g in body.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    dt = ob.modifiers.new("dt", "DATA_TRANSFER")
    dt.object = body
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    dt.layers_vgroup_select_src = "ALL"
    dt.layers_vgroup_select_dst = "NAME"
    activate(ob)
    bpy.ops.object.modifier_apply(modifier=dt.name)
    ob.parent = rig
    am = ob.modifiers.new("arm", "ARMATURE")
    am.object = rig

def to_bone(ob, bname):
    # Rigid pieces: all their weight on one bone
    vg = ob.vertex_groups.new(name=bname)
    vg.add([v.index for v in ob.data.vertices], 1.0, "REPLACE")
    ob.parent = rig
    am = ob.modifiers.new("arm", "ARMATURE")
    am.object = rig

for ob in (body, shirt, kurta, uniform, trousers, vest, blouse, lungi, saree, gamchha, sandals, hair_m, hair_f, cap_ob, hat_ob, band):
    box_uv(ob, 4.0)
for ob in (shirt, kurta, uniform, trousers, vest, blouse, lungi, saree, gamchha, sandals):
    skin_to_body(ob)
for ob in (hair_m, hair_f, cap_ob, hat_ob, band):
    to_bone(ob, "head")

# Clean names (the game looks pieces up by name)
for ob, n in ((hair_m, "hair_short"), (hair_f, "hair_long"), (cap_ob, "cap"), (hat_ob, "hat"), (band, "headband"), (sandals, "sandals")):
    ob.name = n

pieces = [body, shirt, kurta, uniform, trousers, vest, blouse, lungi, saree, gamchha, sandals, hair_m, hair_f, cap_ob, hat_ob, band]
print("tris:", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in pieces})
export("human.glb", pieces + [rig])

# ---------------------------------------------------------------- Hand props
reset()
gunmetal = material("gunmetal", (0.02, 0.022, 0.025), 0.35, 0.8)
gunwood = material("gunwood", (0.08, 0.035, 0.015), 0.55)
def box(name, size, at, mat):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0] + at[0], v.co.y * size[1] + at[1], v.co.z * size[2] + at[2]))
    return mesh_from_bmesh(name, bm, mat)
def cyl(name, r, depth, at, mat, axis="Y", seg=12, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r2 if r2 is not None else r, depth=depth)
    if axis == "Y":
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(math.radians(90), 3, "X"))
    bmesh.ops.translate(bm, verts=bm.verts, vec=at)
    return mesh_from_bmesh(name, bm, mat)
# Rifle along -Y (forward), grip at the origin
rifle = join([
    box("stock", (0.045, 0.28, 0.09), (0, 0.2, -0.02), gunwood),
    box("body", (0.04, 0.32, 0.06), (0, -0.08, 0.01), gunmetal),
    box("fore", (0.045, 0.22, 0.05), (0, -0.3, 0.0), gunwood),
    cyl("barrel", 0.012, 0.5, (0, -0.55, 0.025), gunmetal),
    box("mag", (0.03, 0.06, 0.14), (0, -0.12, -0.07), gunmetal),
    box("sight", (0.01, 0.03, 0.025), (0, -0.78, 0.045), gunmetal),
], "prop_rifle")
rod = join([cyl("rod", 0.008, 2.4, (0, -1.1, 0), material("rod", (0.3, 0.24, 0.1), 0.6), seg=6, r2=0.003),
            cyl("reel", 0.025, 0.03, (0, 0.05, -0.03), gunmetal, axis="X")], "prop_rod")
broom = join([cyl("handle", 0.012, 0.9, (0, -0.35, 0), material("broomstick", (0.25, 0.18, 0.08), 0.7), seg=6),
              cyl("bristle", 0.05, 0.35, (0, -0.95, 0), material("bristle", (0.32, 0.24, 0.1), 0.9), seg=10, r2=0.09)], "prop_broom")
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.04)
gren = join([mesh_from_bmesh("g", bm, material("grenade", (0.06, 0.08, 0.04), 0.6)), cyl("lever", 0.008, 0.04, (0, 0, 0.045), gunmetal, axis="Z")], "prop_grenade")
for o in (rifle, rod, broom, gren):
    shade_smooth(o, 35)
export("props.glb")
