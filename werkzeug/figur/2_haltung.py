# 2_haltung.py – Skelett in den stehenden Körper setzen, Flughaltung einnehmen (Oberkörper 32° zurück, Kopf aufrecht, Hände an den Bremsen, Beine vorn).
# Aufruf: blender -b --factory-startup --python 2_haltung.py -- <koerper.blend> <ziel.blend> [bilderordner]
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemein import *
arg = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
lade(arg[0]); K = bpy.data.objects["Koerper"]; A = [bpy.data.objects[n] for n in ("AugeL", "AugeR")]
for o in [K] + A:
    for p in o.data.polygons: p.use_smooth = True
arm = bpy.data.objects.new("Skelett", bpy.data.armatures.new("Skelett")); bpy.context.scene.collection.objects.link(arm); aktiv(arm); bpy.ops.object.mode_set(mode="EDIT"); E = arm.data.edit_bones
def knochen(n, a, b, eltern=None):
    k = E.new(n); k.head = a; k.tail = b; k.parent = E.get(eltern) if eltern else None; return k
G = GELENK
knochen("huefte", HUEFTE, G["bauch"]); knochen("bauch", G["bauch"], G["brust"], "huefte"); knochen("brust", G["brust"], G["hals"], "bauch"); knochen("hals", G["hals"], G["kopf"], "brust"); knochen("kopf", G["kopf"], G["scheitel"], "hals")
for s, f in (("L", lambda v: v.copy()), ("R", spiegel)):
    knochen("schulter" + s, f(Vector((0.03, 0.0, 1.43))), f(G["schulter"]), "brust"); knochen("ober" + s, f(G["schulter"]), f(G["ellbogen"]), "schulter" + s); knochen("unter" + s, f(G["ellbogen"]), f(G["hand"]), "ober" + s); knochen("hand" + s, f(G["hand"]), f(G["finger"]), "unter" + s)
    knochen("schenkel" + s, f(G["huefte"]), f(G["knie"]), "huefte"); knochen("wade" + s, f(G["knie"]), f(G["knoechel"]), "schenkel" + s); knochen("fuss" + s, f(G["knoechel"]), f(G["zeh"]), "wade" + s)
bpy.ops.object.mode_set(mode="OBJECT")
aktiv(K, arm); bpy.ops.object.parent_set(type="ARMATURE_AUTO")
for o in A:
    g = o.vertex_groups.new(name="kopf"); g.add(range(len(o.data.vertices)), 1, "REPLACE"); m = o.modifiers.new("Armature", "ARMATURE"); m.object = arm; o.parent = arm
print("Q Gruppen", len(K.vertex_groups), "ohne Gewicht", sum(1 for v in K.data.vertices if not v.groups))
# Haltung: jeden Knochen in Figurachsen ausrichten. ziel(name, richtung): dreht den Knochen so, dass er in „richtung“ zeigt (kürzester Weg)
P = arm.pose.bones; bpy.context.view_layer.update()
def auf(): bpy.context.view_layer.update()
def dreh(name, rot):                       # rot: Drehung in Figurachsen um den Knochenkopf, zusätzlich zur jetzigen Lage
    b = P[name]; M = b.matrix.copy(); k = M.translation.copy(); b.matrix = Matrix.Translation(k) @ rot.to_4x4() @ Matrix.Translation(-k) @ M; auf()
def ziel(name, richtung):
    b = P[name]; d = (b.tail - b.head).normalized(); dreh(name, d.rotation_difference(Vector(richtung).normalized()).to_matrix())
X = lambda g: Matrix.Rotation(math.radians(g), 3, "X")
dreh("huefte", X(-LEHNE * 180 / math.pi))      # zurücklehnen: oben nach hinten (+y)
print("Q Brust zeigt nach", (P["brust"].tail - P["brust"].head).normalized())
dreh("bauch", X(3)); dreh("brust", X(3)); dreh("hals", X(12)); dreh("kopf", X(16))
b = HUEFTE; hand = {}
for s, v in (("L", 1), ("R", -1)):
    dreh("schulter" + s, Matrix.Rotation(math.radians(-14 * v), 3, "Y"))
    # Hand am Griff (Spiel: ±0,292 | 0,385−0,64·b | 0,02−0,33·b bei b = 0,1), Ellbogen nach außen unten hinten
    griff = b - SPIEL_BECKEN + Vector((0.294 * v, -0.010, 0.325)); sch = P["ober" + s].head.copy(); d = griff - sch; OA = (G["ellbogen"] - G["schulter"]).length; UA = (G["hand"] - G["ellbogen"]).length + 0.08
    L = min(d.length, OA + UA - 0.003); a = (OA * OA - UA * UA + L * L) / (2 * L); h = math.sqrt(max(0, OA * OA - a * a)); d.normalize(); pol = Vector((0.7 * v, 0.45, -0.9)); pol = (pol - d * pol.dot(d)).normalized()
    ell = sch + d * a + pol * h; print("Q Schulter", sch - b, "Ellbogen", ell - b, "Griff", griff - b, "Abstand", L)
    ziel("ober" + s, ell - sch); ziel("unter" + s, griff - ell); ziel("hand" + s, griff - ell); hand[s] = (ell, griff)
    ziel("schenkel" + s, Vector((0.10 * v, -0.97, 0.05))); ziel("wade" + s, Vector((-0.10 * v, -0.97, -0.16))); ziel("fuss" + s, Vector((0.02 * v, -0.75, 0.6)))
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=arg[1], compress=True)
if len(arg) > 2:
    k = buehne(800, 800); K.data.materials.append(stoff("Haut", (0.55, 0.36, 0.26))); c = HUEFTE + Vector((0, -0.15, 0.2))
    bild(k, c + Vector((-2.6, 0.2, 0.3)), c, arg[2] + "/h-seite.png"); bild(k, c + Vector((-1.3, -2.3, 0.6)), c, arg[2] + "/h-vorn.png"); bild(k, c + Vector((1.2, 2.2, 0.8)), c, arg[2] + "/h-hinten.png")
