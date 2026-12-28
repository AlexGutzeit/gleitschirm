# 1_koerper.py – Körper „Body Male – Realistic“ (Blender Studio, Dan Ulrich, CC0) aus dem Paket ziehen: Unterteilung 1, mittig, auf 1,78 m gebracht.
# Aufruf: blender -b --factory-startup --disable-autoexec <human_base_meshes_bundle.blend> --python 1_koerper.py -- <ziel.blend>
# Achsen wie im Paket: Blick nach −y, oben +z, linke Körperseite +x (im Spiel: x_s = −x, y_s = z, z_s = y).
import bpy, sys
from mathutils import Matrix
ZIEL = sys.argv[-1]; GROESSE = 1.78
o = bpy.data.objects["GEO-body_male_realistic"]; augen = [bpy.data.objects["GEO-body_male_realistic.eye." + s] for s in "LR"]
o.modifiers[0].levels = 1; o.modifiers[0].render_levels = 1
dg = bpy.context.evaluated_depsgraph_get()
def netz(q, name):
    m = bpy.data.meshes.new_from_object(q.evaluated_get(dg)); m.transform(q.matrix_world); m.name = name; return m
def lc(l):
    l.exclude = False; l.hide_viewport = False
    for k in l.children: lc(k)
lc(bpy.context.view_layer.layer_collection); o.hide_viewport = False; o.hide_set(False); dg = bpy.context.evaluated_depsgraph_get()
k = netz(o, "Koerper"); a = [netz(q, "Auge" + q.name[-1]) for q in augen]
cx = (min(v.co.x for v in k.vertices) + max(v.co.x for v in k.vertices)) / 2; h = max(v.co.z for v in k.vertices); f = GROESSE / h
for m in [k] + a: m.transform(Matrix.Scale(f, 4) @ Matrix.Translation((-cx, 0, 0)))
print("Q Ecken", len(k.vertices), "Maßstab", f)
bpy.ops.wm.read_factory_settings(use_empty=True) if False else None
neu = bpy.data.scenes.new("Figur")
for m in [k] + a:
    m.materials.clear(); q = bpy.data.objects.new(m.name, m); neu.collection.objects.link(q)
bpy.data.libraries.write(ZIEL, {neu}, fake_user=True, compress=True)
