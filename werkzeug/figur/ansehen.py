# ansehen.py – das leichte, gebackene Modell von allen Seiten zeichnen (Prüfbild). Aufruf: blender -b fertig/fertig.blend --python ansehen.py -- <fertig-Ordner> <aus> [L|Fern] [nah]
import bpy, sys, math, os
from mathutils import Vector
arg = sys.argv[sys.argv.index("--") + 1:]; Q, AUS = arg[0], arg[1]; VOR = arg[2] if len(arg) > 2 else "L"; NAH = len(arg) > 3; sc = bpy.context.scene
zeig = [o for o in bpy.data.objects if o.type == "MESH" and (o.name.startswith("L") if VOR == "L" else o.name.startswith("Fern"))]
for o in bpy.data.objects: o.hide_render = o not in zeig and o.type == "MESH"
def lade(n, daten): b = bpy.data.images.load(f"{Q}/{n}.png"); b.colorspace_settings.name = "Non-Color" if daten else "sRGB"; return b
FA, RE = lade("farbe", False), lade("relief", True)
def stoff(name, ton, rauh, metall=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; T = m.node_tree; b = T.nodes["Principled BSDF"]; f = T.nodes.new("ShaderNodeTexImage"); f.image = FA; r = T.nodes.new("ShaderNodeTexImage"); r.image = RE; n = T.nodes.new("ShaderNodeNormalMap"); n.uv_map = "atlas"; T.links.new(r.outputs[0], n.inputs[1]); T.links.new(n.outputs[0], b.inputs["Normal"])
    x = T.nodes.new("ShaderNodeMix"); x.data_type = "RGBA"; x.blend_type = "MULTIPLY"; x.inputs[0].default_value = 1; T.links.new(f.outputs[0], x.inputs[6]); x.inputs[7].default_value = (*ton, 1); T.links.new(x.outputs[2], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = rauh; return m
S = {"Jacke": stoff("a", (0.02, 0.16, 0.50), 0.75), "Helm": stoff("b", (0.85, 0.85, 0.85), 0.3), "Brille": stoff("c", (1, 1, 1), 0.08)}; rest = stoff("d", (1, 1, 1), 0.7)
for o in zeig: o.data.materials.clear(); o.data.materials.append(next((m for k, m in S.items() if k in o.name), rest))
for p in zeig: 
    for f in p.data.polygons: f.material_index = 0
lo, hi = [Vector([f(max(((o.matrix_world @ Vector(c))[i] for c in o.bound_box)) if f is max else min(((o.matrix_world @ Vector(c))[i] for c in o.bound_box)) for o in zeig) for i in range(3)]) for f in (min, max)]; mitte = (lo + hi) / 2
if NAH: mitte = Vector((0, hi.y - 0.35, hi.z - 0.33))
sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.render.resolution_x = 760; sc.render.resolution_y = 640; sc.view_settings.view_transform = "Standard"
w = sc.world or bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.68, 0.85, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.7
l = bpy.data.objects.new("S", bpy.data.lights.new("S", "SUN")); l.data.energy = 3; l.rotation_euler = (math.radians(48), 0, math.radians(35)); sc.collection.objects.link(l)
c = bpy.data.objects.new("C", bpy.data.cameras.new("C")); sc.collection.objects.link(c); sc.camera = c; c.data.lens = 60
for n, r in (("vorn", (0.5, -1, 0.25)), ("seite", (1, -0.1, 0.15)), ("hinten", (-0.55, 1, 0.35))):
    d = Vector(r).normalized() * (1.55 if NAH else 3.0); c.location = mitte + d; c.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); sc.render.filepath = f"{AUS}-{n}.png"; bpy.ops.render.render(write_still=True)
print("Q", len(zeig), "Teile gezeichnet")
