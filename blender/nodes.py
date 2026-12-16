"""Small helpers for building Blender shader node graphs from Python, and for baking them.

Seamless textures: UV (u, v) is wrapped onto a flat torus in 4D,
(sx·cos 2πu, sx·sin 2πu, sy·cos 2πv, sy·sin 2πv), and fed to Blender's 4D noise and Voronoi,
so every baked texture tiles perfectly in both directions.
"""
import math
import bpy

TAU = math.tau


class Graph:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self.uv_sep = None

    # -- generic node creation: inputs given as values or as sockets / nodes
    def node(self, kind, out=None, **inputs):
        n = self.nt.nodes.new(kind)
        for key, val in inputs.items():
            if key.startswith("_"):
                setattr(n, key[1:], val)
                continue
            sock = n.inputs[key] if not isinstance(key, int) else n.inputs[key]
            self.set(sock, val)
        return n if out is None else n.outputs[out]

    def set(self, sock, val):
        if isinstance(val, bpy.types.NodeSocket):
            self.nt.links.new(val, sock)
        elif isinstance(val, bpy.types.Node):
            self.nt.links.new(val.outputs[0], sock)
        else:
            if isinstance(val, (int, float)) and getattr(sock, "type", "") == "RGBA":
                val = (val, val, val, 1.0)
            sock.default_value = val

    def out(self, n, name=0):
        return n.outputs[name]

    # -- math helpers (return sockets)
    def math(self, op, a, b=0.0, clamp=False):
        n = self.nt.nodes.new("ShaderNodeMath")
        n.operation = op
        n.use_clamp = clamp
        self.set(n.inputs[0], a)
        self.set(n.inputs[1], b)
        return n.outputs[0]

    def add(self, a, b): return self.math("ADD", a, b)
    def sub(self, a, b): return self.math("SUBTRACT", a, b)
    def mul(self, a, b): return self.math("MULTIPLY", a, b)
    def mx(self, a, b): return self.math("MAXIMUM", a, b)
    def mn(self, a, b): return self.math("MINIMUM", a, b)

    def smooth(self, x, lo, hi):
        n = self.nt.nodes.new("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHSTEP"
        self.set(n.inputs["Value"], x)
        n.inputs["From Min"].default_value = lo
        n.inputs["From Max"].default_value = hi
        return n.outputs["Result"]

    def remap(self, x, lo, hi, to_lo=0.0, to_hi=1.0):
        n = self.nt.nodes.new("ShaderNodeMapRange")
        self.set(n.inputs["Value"], x)
        n.inputs["From Min"].default_value = lo
        n.inputs["From Max"].default_value = hi
        n.inputs["To Min"].default_value = to_lo
        n.inputs["To Max"].default_value = to_hi
        return n.outputs["Result"]

    def mix(self, a, b, fac, blend="MIX"):
        n = self.nt.nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        n.blend_type = blend
        self.set(n.inputs["Factor"], fac)
        self.set(n.inputs[6], a)
        self.set(n.inputs[7], b)
        return n.outputs[2]

    def mixf(self, a, b, fac):
        n = self.nt.nodes.new("ShaderNodeMix")
        n.data_type = "FLOAT"
        self.set(n.inputs["Factor"], fac)
        self.set(n.inputs[2], a)
        self.set(n.inputs[3], b)
        return n.outputs[0]

    def rgb(self, r, g, b):
        n = self.nt.nodes.new("ShaderNodeRGB")
        n.outputs[0].default_value = (r, g, b, 1)
        return n.outputs[0]

    def ramp(self, x, stops):
        """Colour ramp: stops = [(pos, (r, g, b)), ...]"""
        n = self.nt.nodes.new("ShaderNodeValToRGB")
        self.set(n.inputs[0], x)
        cr = n.color_ramp
        while len(cr.elements) > 1:
            cr.elements.remove(cr.elements[-1])
        cr.elements[0].position = stops[0][0]
        cr.elements[0].color = (*stops[0][1], 1)
        for p, c in stops[1:]:
            e = cr.elements.new(p)
            e.color = (*c, 1)
        return n.outputs[0]

    # -- UV and seamless 4D coordinates
    def uv(self):
        if self.uv_sep is None:
            tc = self.node("ShaderNodeTexCoord")
            sep = self.node("ShaderNodeSeparateXYZ")
            self.nt.links.new(tc.outputs["UV"], sep.inputs[0])
            self.uv_sep = sep
        return self.uv_sep.outputs[0], self.uv_sep.outputs[1]

    def torus(self, sx=1.0, sy=1.0, ox=0.0, oy=0.0):
        """Seamless 4D coordinates. sx, sy stretch the pattern along u and v."""
        u, v = self.uv()
        a = self.mul(self.add(u, ox), TAU)
        b = self.mul(self.add(v, oy), TAU)
        vec = self.node("ShaderNodeCombineXYZ")
        self.set(vec.inputs[0], self.mul(self.math("COSINE", a), sx))
        self.set(vec.inputs[1], self.mul(self.math("SINE", a), sx))
        self.set(vec.inputs[2], self.mul(self.math("COSINE", b), sy))
        w = self.mul(self.math("SINE", b), sy)
        return vec.outputs[0], w

    def noise(self, scale=4.0, detail=6.0, rough=0.55, sx=1.0, sy=1.0, seed=0.0, distortion=0.0, out="Fac", lac=2.0):
        vec, w = self.torus(sx, sy)
        n = self.nt.nodes.new("ShaderNodeTexNoise")
        n.noise_dimensions = "4D"
        self.set(n.inputs["Vector"], vec)
        self.set(n.inputs["W"], self.add(w, seed * 7.31))
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        n.inputs["Lacunarity"].default_value = lac
        n.inputs["Distortion"].default_value = distortion
        return n.outputs[out]

    def voronoi(self, scale=5.0, feature="F1", metric="EUCLIDEAN", sx=1.0, sy=1.0, seed=0.0, out="Distance", rand=1.0):
        vec, w = self.torus(sx, sy)
        n = self.nt.nodes.new("ShaderNodeTexVoronoi")
        n.voronoi_dimensions = "4D"
        n.feature = feature
        n.distance = metric
        self.set(n.inputs["Vector"], vec)
        self.set(n.inputs["W"], self.add(w, seed * 5.17))
        n.inputs["Scale"].default_value = scale
        n.inputs["Randomness"].default_value = rand
        return n.outputs[out]


def setup_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    sc.view_settings.view_transform = "Standard"
    sc.render.bake.margin = 0
    bpy.ops.mesh.primitive_plane_add(size=1)
    return sc, bpy.context.object


def bake_texture(plane, graph, outputs, size, path_prefix):
    """outputs: dict with 'albedo' (color socket), 'height' (0..1), 'rough', 'metal' (optional),
    'bump' (strength). Writes <prefix>_albedo.png, _normal.png, _data.png (R=height G=rough B=metal)."""
    import numpy as np
    sc = bpy.context.scene
    nt = graph.nt
    out = graph.node("ShaderNodeOutputMaterial")
    plane.data.materials.clear()
    plane.data.materials.append(graph.mat)
    img_node = graph.node("ShaderNodeTexImage")
    nt.nodes.active = img_node
    results = {}

    def bake_emit(sock, colorspace, name):
        em = graph.node("ShaderNodeEmission")
        graph.set(em.inputs["Color"], sock)
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        img = bpy.data.images.new(name, size, size, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        img_node.image = img
        bpy.ops.object.bake(type="EMIT")
        px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)
        return px[..., :3]

    results["albedo"] = bake_emit(outputs["albedo"], "sRGB", "albedo")
    data = np.zeros((size, size, 3), np.float32)
    data[..., 0] = bake_emit(outputs["height"], "Non-Color", "h")[..., 0]
    data[..., 1] = bake_emit(outputs["rough"], "Non-Color", "r")[..., 0]
    if "metal" in outputs:
        data[..., 2] = bake_emit(outputs["metal"], "Non-Color", "m")[..., 0]
    # Normal map from the height, through Blender's bump node
    bsdf = graph.node("ShaderNodeBsdfPrincipled")
    bump = graph.node("ShaderNodeBump")
    graph.set(bump.inputs["Height"], outputs["height"])
    bump.inputs["Strength"].default_value = outputs.get("bump", 1.0)
    bump.inputs["Distance"].default_value = outputs.get("bump_distance", 0.02)
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    img = bpy.data.images.new("n", size, size, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img_node.image = img
    sc.render.bake.normal_space = "TANGENT"
    bpy.ops.object.bake(type="NORMAL")
    results["normal"] = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)[..., :3]
    results["data"] = data
    return results
