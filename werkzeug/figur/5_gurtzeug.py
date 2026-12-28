# 5_gurtzeug.py – Liegegurtzeug: Hülle aus Spanten (Rücken, Sitz, Beinsack), Nähte festgehalten, dazwischen als Stoff mit etwas Innendruck simuliert;
# dazu Schulter-, Haupt- und Brustgurte auf der Jacke.   Aufruf: blender -b <kopf.blend> --python 5_gurtzeug.py -- <ziel.blend> [bilderordner]
import bpy, sys, os, bmesh, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemein import *
from mathutils.bvhtree import BVHTree
arg = sys.argv[sys.argv.index("--") + 1:]; sc = bpy.context.scene; J = bpy.data.objects["Jacke"]
MITTE = HUEFTE - SPIEL_BECKEN                                            # Karabinermitte; W(x, y, z): Spielachsen → Blender
def W(x, y, z): return MITTE + Vector((-x, z, y))
OB = Vector((0, math.cos(LEHNE), math.sin(LEHNE))); RU = Vector((0, -math.sin(LEHNE), math.cos(LEHNE))); BE = Vector((0, -0.30, 0.03))       # Spielachsen
def T(s, r): p = BE + OB * s + RU * r; return p.y, p.z
# Spanten: Mitte (y, z), halbe Breite, Höhe zur Körperseite / nach außen, Eckigkeit
SP = [(*T(0.47, 0.150), 0.060, 0.02, 0.018, 2.2), (*T(0.44, 0.145), 0.130, 0.04, 0.045, 2.4), (*T(0.36, 0.125), 0.180, 0.06, 0.070, 2.6), (*T(0.25, 0.095), 0.205, 0.09, 0.090, 2.7), (*T(0.13, 0.065), 0.215, 0.12, 0.105, 2.8), (*T(0.02, 0.040), 0.222, 0.15, 0.120, 2.8),
  (-0.395, 0.055, 0.225, 0.150, 0.130, 2.8), (-0.440, -0.03, 0.225, 0.140, 0.135, 2.8), (-0.415, -0.15, 0.225, 0.145, 0.140, 2.7), (-0.375, -0.30, 0.222, 0.150, 0.140, 2.6), (-0.345, -0.46, 0.212, 0.150, 0.135, 2.5), (-0.340, -0.62, 0.198, 0.142, 0.126, 2.4),
  (-0.345, -0.78, 0.178, 0.130, 0.114, 2.3), (-0.350, -0.92, 0.150, 0.112, 0.098, 2.2), (-0.356, -1.03, 0.112, 0.085, 0.076, 2.1), (-0.362, -1.10, 0.068, 0.052, 0.048, 2.0), (-0.366, -1.135, 0.022, 0.017, 0.016, 2.0)]
def cr(a, b, c, d, t): return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3)
fein = []
for i in range(len(SP) - 1):
    a, b, c, d = SP[max(0, i - 1)], SP[i], SP[i + 1], SP[min(len(SP) - 1, i + 2)]
    for k in range(12): fein.append([cr(a[j], b[j], c[j], d[j], k / 12) for j in range(6)])
fein.append(list(SP[-1])); lang = [0]
for a, b in zip(fein, fein[1:]): lang.append(lang[-1] + math.hypot(a[0] - b[0], a[1] - b[1]))
NV = 210; NU = 88; spant = []
for k in range(NV + 1):
    s = lang[-1] * k / NV; i = max(1, next((n for n, l in enumerate(lang) if l >= s), len(lang) - 1)); t = (s - lang[i - 1]) / max(1e-9, lang[i] - lang[i - 1]); spant.append([fein[i - 1][j] + (fein[i][j] - fein[i - 1][j]) * t for j in range(6)] + [s])
print("Q Länge", lang[-1])
bm = bmesh.new(); R = []; U = bm.verts.layers.float.new("winkel"); V = bm.verts.layers.float.new("laenge")
for k, (y, z, a, bo, bu, e, s) in enumerate(spant):
    q, p = spant[min(NV, k + 1)], spant[max(0, k - 1)]; ty, tz = q[0] - p[0], q[1] - p[1]; l = math.hypot(ty, tz) or 1; ny, nz = tz / l, -ty / l      # Normale zur Körperseite (oben bzw. vorn)
    if ny * 1 + nz * -0.3 < 0: ny, nz = -ny, -nz
    ring = []
    for u in range(NU):
        w = 2 * math.pi * u / NU; c, si = math.sin(w), math.cos(w); x = a * math.copysign(abs(c) ** (2 / e), c); h = (bo if si > 0 else bu) * math.copysign(abs(si) ** (2 / e), si); v = bm.verts.new(W(x, y + ny * h, z + nz * h)); v[U] = w; v[V] = s; ring.append(v)
    R.append(ring)
for k in range(NV):
    for u in range(NU): bm.faces.new((R[k][u], R[k + 1][u], R[k + 1][(u + 1) % NU], R[k][(u + 1) % NU]))
bm.faces.new(R[0]); bm.faces.new(R[-1][::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
# Nähte: Längsnähte (Winkel ab Oberseite) und Quernähte (Länge entlang der Mittellinie, 0 = Schulterblatt)
LN = [math.radians(g) for g in (38, 78, 112, 148, 180, 212, 248, 282, 322)]; QN = [0.10, 0.27, 0.50, 0.66, 0.86, 1.06, 1.26, 1.44]
UE = 2 * math.pi / NU; VE = lang[-1] / NV
def naht(v): return any(abs(v[U] - g) < UE * 0.51 for g in LN) or any(abs(v[V] - q) < VE * 0.51 for q in QN)
fest = [v.index for v in bm.verts if False]; bm.verts.index_update(); fest = [v.index for v in bm.verts if naht(v) or v[V] < 0.03 or v[V] > lang[-1] - 0.03]
for f in bm.faces: f.smooth = True
def feld(w, s):                                                          # Farbe je Stoffbahn: 0 Grund, 1 Oberseite, 2 Akzent, 3 Unterseite (robust)
    w = math.degrees(w) % 360; w = min(w, 360 - w)
    if s < 0.50: return 3 if w <= 112 or s < 0.10 else 2 if w < 148 else 1      # Rücken: helles Mittelfeld (Bergzeichen in 6_backen.py), außen Akzent, oben dunkler Wulst
    if 78 < w < 112 and s < 1.44: return 2
    if s > 1.44: return 2
    return 1 if w < 38 else 0 if w < 112 else 3
for f in bm.faces:
    if len(f.verts) > 4: continue
    ws = [v[U] for v in f.verts]; w = sum(ws) / 4 if max(ws) - min(ws) < 3 else 0.02; f.material_index = feld(w, sum(v[V] for v in f.verts) / 4)
m = bpy.data.meshes.new("Gurtzeug"); bm.to_mesh(m); bm.free(); P = bpy.data.objects.new("Gurtzeug", m); sc.collection.objects.link(P)
g = P.vertex_groups.new(name="fest"); g.add(fest, 1.0, "REPLACE")
for n, f, r in (("Grund", (0.045, 0.050, 0.060), 0.75), ("Oben", (0.095, 0.105, 0.120), 0.7), ("Akzent", (0.62, 0.13, 0.015), 0.6), ("Unten", (0.022, 0.024, 0.028), 0.85)): m.materials.append(stoff("GZ" + n, f, r))
aktiv(P); bpy.ops.object.modifier_add(type="CLOTH"); c = P.modifiers["Cloth"].settings
c.quality = 6; c.mass = 0.25; c.tension_stiffness = c.compression_stiffness = 30; c.shear_stiffness = 12; c.bending_stiffness = 1.0; c.tension_damping = c.compression_damping = 8; c.bending_damping = 0.8; c.air_damping = 3
c.shrink_min = -0.035; c.vertex_group_mass = "fest"; c.pin_stiffness = 1; c.use_pressure = True; c.uniform_pressure_force = 2.2; P.modifiers["Cloth"].collision_settings.use_collision = False; P.modifiers["Cloth"].point_cache.frame_end = 40
for f in range(1, 41): sc.frame_set(f)
dg = bpy.context.evaluated_depsgraph_get(); fertig = bpy.data.meshes.new_from_object(P.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); P.modifiers.clear(); P.data = fertig; sc.frame_set(1)
bm = bmesh.new(); bm.from_mesh(P.data); bm.normal_update(); bm.verts.ensure_lookup_table(); fs = set(fest)
for v in bm.verts:
    if v.index in fs and v.link_faces: v.co -= v.normal * 0.0022                                                # Naht liegt etwas tiefer
bm.to_mesh(P.data); bm.free()
# ---- Gurte: Bänder, die auf Jacke bzw. Gurtzeug liegen
def flaeche(o): return BVHTree.FromPolygons([o.matrix_world @ v.co for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])
fj, fp = flaeche(J), flaeche(P)
def auflegen(p, ab, baeume):
    best = None
    for b in baeume:
        o, n, i, d = b.find_nearest(p)
        if o is not None: h = (p - o).dot(n); best = max(best, ab - h) if best is not None else ab - h; bn = n if best == ab - h else bn if best is not None else n
    return p + bn * best if best > 0 else p
def band(name, pkt, breite, quer, dick=0.0025, baeume=(fj,), ab=0.004, n=60, zieh=True):
    P0 = [Vector(p) for p in pkt]; L = []
    for i in range(n + 1):
        t = i / n * (len(P0) - 1); k = min(len(P0) - 2, int(t)); f = t - k; a, b, c, d = P0[max(0, k - 1)], P0[k], P0[k + 1], P0[min(len(P0) - 1, k + 2)]; p = Vector([cr(a[j], b[j], c[j], d[j], f) for j in range(3)]); L.append(auflegen(p, ab, baeume) if baeume else p)
    for _ in range(8): L = [L[0]] + [auflegen((L[i - 1] + L[i] * 2 + L[i + 1]) / 4, ab, baeume) if baeume else L[i] for i in range(1, n)] + [L[-1]]
    # Querrichtung: Flächennormale stark geglättet, sonst folgt das Band jeder Falte der Jacke und wird zackig
    NN = []
    for p in L:
        if baeume: NN.append(min((b.find_nearest(p) for b in baeume), key=lambda r: r[3])[1].copy())
        else: NN.append(None)
    if baeume:
        for _ in range(30): NN = [((NN[max(0, i - 1)] + NN[i] * 2 + NN[min(n, i + 1)]) / 4).normalized() for i in range(n + 1)]
        for _ in range(10): L = [L[0]] + [(L[i - 1] + L[i] * 2 + L[i + 1]) / 4 for i in range(1, n)] + [L[-1]]
    bm = bmesh.new(); alt = None
    for i, p in enumerate(L):
        tg = (L[min(n, i + 1)] - L[max(0, i - 1)]).normalized(); qr = tg.cross(NN[i]).normalized() if baeume else (Vector(quer) - tg * tg.dot(Vector(quer))).normalized()
        rh = [bm.verts.new(p + qr * breite * w) for w in (-0.5, -0.38, 0, 0.38, 0.5)]
        if alt:
            for j in range(4): bm.faces.new((alt[j], alt[j + 1], rh[j + 1], rh[j]))
        alt = rh
    me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); aktiv(o); md = o.modifiers.new("d", "SOLIDIFY"); md.thickness = dick; md.offset = 0; bpy.ops.object.modifier_apply(modifier="d")
    for q in o.data.polygons: q.use_smooth = True
    return o
def aufRumpf(x, s, r): y, z = T(s, r); return W(x, y, z)
gurte = []
for v in (1, -1):
    gurte.append(band("Schultergurt%+d" % v, [aufRumpf(0.075 * v, 0.40, 0.17), aufRumpf(0.095 * v, 0.50, 0.13), aufRumpf(0.105 * v, 0.555, 0.03), aufRumpf(0.115 * v, 0.50, -0.09), aufRumpf(0.130 * v, 0.38, -0.15), aufRumpf(0.160 * v, 0.22, -0.16), aufRumpf(0.190 * v, 0.08, -0.13)], 0.050, (1, 0, 0), 0.008, ab=0.009))
    gurte.append(band("Hauptgurt%+d" % v, [W(0.212 * v, -0.012, 0.004), W(0.218 * v, -0.10, 0.012), W(0.224 * v, -0.20, 0.022), W(0.232 * v, -0.30, 0.03), W(0.235 * v, -0.40, 0.03)], 0.028, (0, 1, 0), 0.003, baeume=(fp,), ab=0.003, n=30))
gurte.append(band("Brustgurt", [W(-0.205, -0.02, -0.004), W(-0.12, -0.035, -0.02), W(0, -0.04, -0.03), W(0.12, -0.035, -0.02), W(0.205, -0.02, -0.004)], 0.026, (0, 0, 1), 0.003, baeume=None, n=24))
aktiv(*gurte); bpy.ops.object.join(); gurte[-1].name = "Gurte"; gurte[-1].data.materials.clear(); gurte[-1].data.materials.append(stoff("GurtBand", (0.018, 0.019, 0.022), 0.8))
bpy.ops.wm.save_as_mainfile(filepath=arg[0], compress=True)
if len(arg) > 1:
    if not sc.camera: buehne()
    kam = sc.camera; sc.render.resolution_x = 1000; sc.render.resolution_y = 800; sc.cycles.samples = 24; z = W(0, -0.08, -0.25)
    bild(kam, z + Vector((-2.6, -0.15, 0.25)), z, arg[1] + "/g1.png", 58); bild(kam, z + Vector((1.5, -2.1, 0.8)), z, arg[1] + "/g2.png", 55); bild(kam, z + Vector((-0.9, 2.3, 0.9)), z, arg[1] + "/g3.png", 55); bild(kam, z + Vector((0.4, -2.0, -0.9)), z, arg[1] + "/g4.png", 55)
