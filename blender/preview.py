"""Render a quick Cycles preview of an exported .glb:  python3 blender/preview.py model.glb out.png [names,..] [yaw_deg] [pose]"""
import sys, math, os
import bpy
from mathutils import Vector
args = sys.argv[1:]
glb, out = args[0], args[1]
names = args[2].split(",") if len(args) > 2 and args[2] else None
yaw = float(args[3]) if len(args) > 3 else 30
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in objs:
    if names and o.name.split(".")[0] not in names:
        o.hide_render = True
vis = [o for o in objs if not o.hide_render]
pts = [o.matrix_world @ Vector(c) for o in vis for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
c = (lo + hi) / 2; size = max((hi - lo).length, 0.5)
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.device = "CPU"
sc.render.resolution_x = sc.render.resolution_y = 520
sc.view_settings.view_transform = "AgX"
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
a = math.radians(yaw)
cam.location = c + Vector((math.sin(a) * size * 1.3, -math.cos(a) * size * 1.3, size * 0.35))
d = c - cam.location
cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
cam.data.lens = 50
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sc.collection.objects.link(sun)
sun.data.energy = 4; sun.rotation_euler = (math.radians(50), 0, math.radians(30))
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.8
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
