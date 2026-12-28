# gemein.py – Maße und Hilfen für die Figur-Skripte. Achsen in Blender: Blick −y, oben +z, linke Körperseite +x.
# Ursprung der Figur im Spiel ist die Mitte zwischen den Karabinern; hier liegt das Becken auf (0, 0, 0) → siehe SPIEL_BECKEN.
import bpy, math
from mathutils import Vector, Matrix, Euler
LEHNE = math.radians(32)                      # wie LEHNE in spiel/js/welt/schirm3d.js
HUEFTE = Vector((0, 0.0, 0.93))               # Becken im stehenden Körper (1,78 m)
SPIEL_BECKEN = Vector((0, 0.03, -0.30))       # BECKEN im Spiel (0, −0.30, 0.03), in Blender-Achsen
GELENK = {                                    # im stehenden Körper gemessen (Querschnitte), linke Seite
  "bauch": Vector((0, -0.02, 1.07)), "brust": Vector((0, 0.0, 1.22)), "hals": Vector((0, 0.015, 1.50)), "kopf": Vector((0, -0.005, 1.60)), "scheitel": Vector((0, 0, 1.78)),
  "schulter": Vector((0.185, 0.010, 1.40)), "ellbogen": Vector((0.305, 0.008, 1.155)), "hand": Vector((0.395, -0.066, 0.933)), "finger": Vector((0.43, -0.115, 0.80)),
  "huefte": Vector((0.095, 0.0, 0.93)), "knie": Vector((0.155, 0.0, 0.50)), "knoechel": Vector((0.185, 0.055, 0.09)), "zeh": Vector((0.21, -0.12, 0.02)),
}
def spiegel(v): return Vector((-v.x, v.y, v.z))
def lade(datei):
    with bpy.data.libraries.load(datei) as (a, b): b.objects = a.objects
    for o in b.objects:
        if o is not None and o.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(o)
def aktiv(*obj):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obj: o.select_set(True)
    bpy.context.view_layer.objects.active = obj[-1]
def stoff(name, farbe, rauh=0.8, metall=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*farbe, 1); b.inputs["Roughness"].default_value = rauh; b.inputs["Metallic"].default_value = metall; m.diffuse_color = (*farbe, 1); return m
def buehne(breite=900, hoehe=900, proben=16):
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = proben; s.cycles.use_denoising = True; s.render.resolution_x = breite; s.render.resolution_y = hoehe
    w = bpy.data.worlds.new("Himmel"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    L = bpy.data.objects.new("Sonne", bpy.data.lights.new("Sonne", "SUN")); L.data.energy = 3.5; L.data.angle = 0.01; L.rotation_euler = (0.8, 0.25, -0.6); s.collection.objects.link(L)
    k = bpy.data.objects.new("Kamera", bpy.data.cameras.new("Kamera")); s.collection.objects.link(k); s.camera = k; return k
def bild(kam, von, nach, datei, brennweite=50):
    von, nach = Vector(von), Vector(nach); kam.data.lens = brennweite; kam.location = von; kam.rotation_euler = (nach - von).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = datei; bpy.ops.render.render(write_still=True)
