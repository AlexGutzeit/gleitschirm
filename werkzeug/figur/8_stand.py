# 8_stand.py – Beine für den stehenden Piloten (nach der Landung): Hose und Stiefel aus dem Körper in Grundhaltung. Schreibt die Gruppe „hose“ als pilot-hose.bin.
# Aufruf: blender -b <koerper.blend> --python 8_stand.py -- <fertig-Ordner>.   Achsen wie im Spiel (x rechts, y oben, z hinten), Füße bei y = 0.
import bpy, sys, os, bmesh, json, struct
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemein import *
AUS = sys.argv[sys.argv.index("--") + 1:][0]; K = bpy.data.objects["Koerper"]; sc = bpy.context.scene
bm = bmesh.new(); bm.from_mesh(K.data); bm.transform(K.matrix_world); bm.normal_update()
zs = [v.co.z for v in bm.verts]; unten = min(zs); print("Q Höhe", round(unten, 3), round(max(zs), 3))
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > unten + 1.08 or abs(v.co.x) > 0.27 and v.co.z > unten + 0.5], context="VERTS"); bm.normal_update()
for v in bm.verts:
    h = v.co.z - unten; v.co += v.normal * (0.012 if h < 0.13 else 0.030 if h < 0.45 else 0.020 if h < 0.8 else 0.012)      # Stiefel, weite Hosenbeine, am Bund enger
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary]); m = bpy.data.meshes.new("Hose"); bm.to_mesh(m); bm.free(); o = bpy.data.objects.new("Hose", m); sc.collection.objects.link(o); aktiv(o)
r = o.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = 0.013; bpy.ops.object.modifier_apply(modifier="r"); s = o.modifiers.new("s", "SMOOTH"); s.iterations = 6; s.factor = 0.6; bpy.ops.object.modifier_apply(modifier="s")
t = o.modifiers.new("t", "TRIANGULATE"); bpy.ops.object.modifier_apply(modifier="t"); d = o.modifiers.new("d", "DECIMATE"); d.ratio = 640 / len(o.data.polygons); bpy.ops.object.modifier_apply(modifier="d"); m = o.data; m.calc_loop_triangles()
u2 = min(v.co.z for v in m.vertices); n = len(m.vertices); pos = np.array([(-v.co.x, v.co.z - u2, v.co.y) for v in m.vertices]); nor = np.array([(-v.normal.x, v.normal.z, v.normal.y) for v in m.vertices]); ix = np.array([i for t in m.loop_triangles for i in t.vertices])
daten = bytearray()
for a, t in ((pos * 20000, "<i2"), (np.hstack([nor * 32767, np.zeros((n, 1))]), "<i2"), (np.tile([0.5, 0.993], (n, 1)) * 65535, "<u2"), (np.zeros((n, 4)), "u1"), (np.tile([255, 0, 0, 0], (n, 1)), "u1"), (ix, "<u2")):
    b = np.round(a).astype(t).tobytes(); daten += b + b"\0" * (-len(b) % 4)
j = json.dumps({"gruppen": {"hose": {"ecken": n, "index": len(ix), "ab": 0}}, "maßstab": 20000}, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
open(AUS + "/pilot-hose.bin", "wb").write(struct.pack("<4sI", b"GSP1", len(j)) + j + daten); print("Q Hose", n, len(ix) // 3, [round(float(x), 2) for x in (*pos.min(0), *pos.max(0))])
