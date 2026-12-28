# 4_kopf.py – Kopf und Hände: Halstuch, Helm (aus der Kopfform gezogen), Sportbrille, Handschuh-Fäuste um die Bremsgriffe.
# Aufruf: blender -b --factory-startup <jacke.blend> --python 4_kopf.py -- <ziel.blend> [bilderordner]
import bpy, sys, os, bmesh, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemein import *
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
arg = sys.argv[sys.argv.index("--") + 1:]; sc = bpy.context.scene; G = GELENK
K = bpy.data.objects["Koerper"]; leib = bpy.data.objects["KoerperFlug"]; J = bpy.data.objects["Jacke"]; arm = bpy.data.objects["Skelett"]
steh = [v.co.copy() for v in K.data.vertices]; flug = [v.co.copy() for v in leib.data.vertices]
def lage(n): b = arm.pose.bones[n]; return arm.matrix_world @ b.matrix @ b.bone.matrix_local.inverted()      # stehend → Flughaltung
MK = lage("kopf"); print("Q Auge im Flug", MK @ Vector((0, -0.129, 1.663)) - HUEFTE + SPIEL_BECKEN)
def netz(name, bm, glatt=True):
    m = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(m); bm.free(); o = bpy.data.objects.new(name, m); sc.collection.objects.link(o)
    for p in m.polygons: p.use_smooth = glatt
    return o
def anwenden(o, art, **w):
    aktiv(o); m = o.modifiers.new(art, art)
    for k, v in w.items(): setattr(m, k, v)
    bpy.ops.object.modifier_apply(modifier=m.name)
def glaette(bm, n, verts=None):
    for _ in range(n): bmesh.ops.smooth_vert(bm, verts=verts or bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
# ---- Helm: im stehenden Kopf bauen (gerade Achsen), danach mit dem Kopfknochen in die Flughaltung
kopf = [p for p in steh if p.z > 1.55]; bm = bmesh.new()
for p in kopf: bm.verts.new(p)
h = bmesh.ops.convex_hull(bm, input=bm.verts); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
H = netz("Helm", bm); H.data.remesh_voxel_size = 0.004; aktiv(H); bpy.ops.object.voxel_remesh()
bm = bmesh.new(); bm.from_mesh(H.data); glaette(bm, 40); bm.normal_update()
for v in bm.verts:                                                                   # Schale 24 mm vor dem Kopf, hinten etwas länger, über den Ohren schlanker
    d = 0.021 + 0.010 * max(0, (v.co.y - 0.02) / 0.1) - 0.006 * min(1, abs(v.co.x) / 0.08); v.co += v.normal * d
glaette(bm, 10); bm.normal_update()
# Kante: vorn über den Brauen, an der Seite hinunter über die Ohren, hinten bis in den Nacken
def kante(p):
    y = p.y; vorn = 1.700; ohr = 1.590; hinten = 1.592
    if y < -0.075: return vorn
    if y < -0.030: t = (y + 0.075) / 0.045; t = t * t * (3 - 2 * t); return vorn + (ohr - vorn) * t
    if y < 0.045: return ohr
    t = min(1, (y - 0.045) / 0.05); return ohr + (hinten - ohr) * t
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < kante(v.co)], context="VERTS"); r = [v for v in bm.verts if v.is_boundary]
for v in r: v.co.z = max(kante(v.co), v.co.z - 0.004) if abs(kante(v.co) - v.co.z) < 0.01 else v.co.z
def randglatt(bm, n):                                                                  # nur entlang der Kante glätten, damit sie nicht schrumpft
    for _ in range(n):
        neu = {}
        for v in bm.verts:
            if v.is_boundary: q = [x.other_vert(v).co for x in v.link_edges if x.is_boundary]; neu[v] = v.co.lerp(sum(q, Vector()) / len(q), 0.5)
        for v, c in neu.items(): v.co = c
randglatt(bm, 25); bm.to_mesh(H.data); bm.free(); 
anwenden(H, "SOLIDIFY", thickness=0.014, offset=-1, use_rim=True); anwenden(H, "BEVEL", width=0.004, segments=2, limit_method="ANGLE", angle_limit=1.0)
# Lüftungsschlitze: drei flache Mulden je Seite, von vorn nach hinten
bm = bmesh.new(); bm.from_mesh(H.data); bm.normal_update()
H.data.update(); bm.free()
# ---- Brille: gewölbte Scheibe vor den Augen, Bügel verschwinden unter dem Helm
bm = bmesh.new(); reihen = []; NX, NY = 28, 7
for j in range(NY + 1):
    t = j / NY * 2 - 1; reihe = []
    for i in range(NX + 1):
        u = i / NX * 2 - 1; a = u * 1.12; r = 0.082
        hoehe = 0.021 * (1 - 0.35 * abs(u) ** 3) * (1 if t > 0 else 1.0 - 0.55 * math.exp(-(u / 0.16) ** 2)); z = 1.662 + t * hoehe + 0.004 * u * u; y = -0.074 - r * math.cos(a) * (1 - 0.05 * t * t) + 0.004 * t
        reihe.append(bm.verts.new((r * math.sin(a) * 1.02, y, z)))
    reihen.append(reihe)
for j in range(NY):
    for i in range(NX): bm.faces.new((reihen[j][i], reihen[j][i + 1], reihen[j + 1][i + 1], reihen[j + 1][i]))
B = netz("Brille", bm); anwenden(B, "SOLIDIFY", thickness=0.0022, offset=0)
bm = bmesh.new()
for v in (1, -1):
    pts = [(0.074, -0.108, 1.668), (0.083, -0.06, 1.668), (0.086, -0.02, 1.666)]
    for a, b in zip(pts, pts[1:]):
        a = Vector((a[0] * v, a[1], a[2])); b = Vector((b[0] * v, b[1], b[2])); q = [bm.verts.new(p + Vector((0.0015 * v * s, 0, 0.004 * t))) for p in (a, b) for s, t in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
        for k in range(4): bm.faces.new((q[k], q[(k + 1) % 4], q[4 + (k + 1) % 4], q[4 + k]))
R = netz("Buegel", bm, False)
# Helmgurt: Band vom Ohr unters Kinn, aus der Haut gehoben
haut = BVHTree.FromPolygons(steh, [tuple(p.vertices) for p in K.data.polygons]); bm = bmesh.new(); alt = None
for i in range(33):
    t = i / 32 * 2 - 1; w = t * 1.75; z = 1.560 + 0.075 * (1 - math.cos(w)) * 0.62; p = Vector((0.095 * math.sin(w), -0.045 + 0.012 * abs(t), z - 0.03)); o, n, _, _ = haut.find_nearest(p); o = o + n * 0.003; quer = Vector((0, 1, 0.15)).normalized() * 0.008; paar = (bm.verts.new(o - quer), bm.verts.new(o + quer))
    if alt: bm.faces.new((alt[0], alt[1], paar[1], paar[0]))
    alt = paar
Gu = netz("Helmgurt", bm); anwenden(Gu, "SOLIDIFY", thickness=0.0018, offset=1)
def ruhe(o, f=lambda p: p):                                                            # Lage im stehenden Körper merken: danach wird eingefärbt
    a = o.data.attributes.new("ruhe", "FLOAT_VECTOR", "POINT")
    for i, v in enumerate(o.data.vertices): a.data[i].vector = f(v.co)
ruhe(H, lambda p: Vector((p.x, p.y, p.z))); a = H.data.attributes.new("rand", "FLOAT", "POINT")
for i, v in enumerate(H.data.vertices): a.data[i].value = v.co.z - kante(v.co)
for o in (H, B, R, Gu): o.data.transform(MK)
# ---- Gesicht: vom Körper bleibt nur, was man sieht (Gesicht, Hals bis zum Halstuch), Haut unter Helm und Kleidung fällt weg
F = leib.copy(); F.data = leib.data.copy(); F.name = "Gesicht"; sc.collection.objects.link(F); bm = bmesh.new(); bm.from_mesh(F.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not (steh[v.index].z > 1.50 and abs(steh[v.index].x) < 0.11 and (steh[v.index].z < kante(steh[v.index]) + 0.03))], context="VERTS"); lay = bm.verts.layers.float_vector.new("ruhe")
MKi = MK.inverted()
for v in bm.verts: v[lay] = MKi @ v.co
bm.to_mesh(F.data); bm.free()
# Jacke: Ruhelage über die Hautfläche übertragen (weich zwischen den Ecken), für Schulterpasse, Reißverschluss und Bündchen
from mathutils.interpolate import poly_3d_calc
pf = [tuple(p.vertices) for p in leib.data.polygons]; bf = BVHTree.FromPolygons(flug, pf); aj = J.data.attributes.new("ruhe", "FLOAT_VECTOR", "POINT"); roh = []
for v in J.data.vertices: o, n, i, d = bf.find_nearest(v.co); ec = pf[i]; g = poly_3d_calc([flug[k] for k in ec], o); roh.append(sum((steh[k] * x for k, x in zip(ec, g)), Vector()))
nb = [[] for _ in roh]
for k in J.data.edges: a, b = k.vertices; nb[a].append(b); nb[b].append(a)
for _ in range(6): roh = [(r + sum((roh[k] for k in q), Vector())) / (1 + len(q)) for r, q in zip(roh, nb)]
for i, r in enumerate(roh): aj.data[i].vector = r
# ---- Halstuch: Haut am Hals 9 mm nach außen, vom Kragen bis unters Kinn, Querfalten
T = leib.copy(); T.data = leib.data.copy(); T.name = "Halstuch"; sc.collection.objects.link(T); bm = bmesh.new(); bm.from_mesh(T.data); bm.verts.ensure_lookup_table(); bm.normal_update()
def tuch(p): return abs(p.x) < 0.115 and p.z > (1.500 if p.y > -0.01 else 1.480) and p.z < 1.572 + 0.22 * min(0.0, p.y + 0.03) + (0.018 if p.y > 0.0 else 0) and not (p.y < -0.095)
for v in bm.verts:
    p = steh[v.index]; v.co += v.normal * (0.0095 + 0.0022 * math.sin(p.z * 330 + 2.2 * math.sin(math.atan2(p.x, -p.y) * 2 + 1)) + 0.0012 * math.sin(p.z * 560 + 3 * math.atan2(p.x, -p.y)))
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not tuch(steh[v.index])], context="VERTS"); glaette(bm, 6, [v for v in bm.verts if v.is_boundary]); bm.to_mesh(T.data); bm.free(); anwenden(T, "SOLIDIFY", thickness=0.004, offset=-1)
# ---- Fäuste: Handschuhe als Kapseln um den Griff legen, verschmelzen, glätten. Eigene Achsen wie im Spiel (faust): y = Unterarm, x = quer (Griff), −z vorn
def kapsel(bm, a, b, r0, r1):
    a, b = Vector(a), Vector(b); d = b - a
    for t in [k / 16 for k in range(17)]: bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r0 + (r1 - r0) * t, matrix=Matrix.Translation(a + d * t))
def faust(v):
    bm = bmesh.new()
    # Handrücken und Handfläche: vom Handgelenk (y = −0,085) zu den Grundgelenken; der Griff liegt bei (0, 0, 0) entlang x in den Fingerbeugen
    for x, l in ((-0.030, -0.004), (-0.010, 0.002), (0.011, 0.002), (0.031, -0.004)): kapsel(bm, (x * 0.62, -0.075, 0.022), (x, 0.006 + l, 0.030), 0.0165, 0.0145)
    kapsel(bm, (-0.017, -0.095, 0.018), (0.017, -0.095, 0.018), 0.021, 0.021)
    for k, (x, l) in enumerate(((-0.031, 0.90), (-0.0105, 1.0), (0.0105, 1.03), (0.031, 0.95))):       # Finger: über den Griff nach vorn, darunter zurück zur Handfläche
        p = [(x, 0.008, 0.030), (x, 0.027 * l, 0.004), (x, 0.013 * l, -0.0225 * l), (x, -0.013, -0.017)]
        for a, b, r0, r1 in zip(p, p[1:], (0.0122, 0.0112, 0.0104), (0.0112, 0.0104, 0.0092)): kapsel(bm, a, b, r0, r1)
    kapsel(bm, (0.027 * v, -0.062, 0.010), (0.041 * v, -0.030, -0.010), 0.0165, 0.0135); kapsel(bm, (0.041 * v, -0.030, -0.010), (0.021 * v, -0.018, -0.030), 0.0128, 0.0100)      # Daumen innen über die Finger
    kapsel(bm, (0, -0.105, 0.015), (0, -0.150, 0.012), 0.029, 0.034)                                     # Stulpe
    o = netz("Faust" + ("L" if v > 0 else "R"), bm); o.data.remesh_voxel_size = 0.0021; aktiv(o); bpy.ops.object.voxel_remesh(); bm = bmesh.new(); bm.from_mesh(o.data); glaette(bm, 4)
    for q in bm.verts:                                                                                    # Stulpe unten abschneiden: verschwindet im Ärmel; Nähte und Knautschfalten
        c = q.co; c += q.normal * (0.0008 * math.sin(c.y * 620 + 60 * c.x) * (1 if -0.10 < c.y < -0.05 else 0.0)); s = abs(c.y + 0.112); c -= q.normal * (0.0016 * math.exp(-(s / 0.0025) ** 2))
    bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
    return o
FL = faust(1); print("Q Faust", len(FL.data.vertices)); FR = FL.copy(); FR.data = FL.data.copy(); FR.name = "FaustR"; FR.data.transform(Matrix.Scale(-1, 4, (1, 0, 0))); FR.data.flip_normals(); sc.collection.objects.link(FR)
# in die Flughaltung setzen (nur fürs Bild und zum Backen): y-Achse der Faust in Richtung Unterarm, Ursprung am Griff
for s, o, v in (("L", FL, 1), ("R", FR, -1)):
    ell = arm.pose.bones["unter" + s].head; griff = HUEFTE - SPIEL_BECKEN + Vector((0.294 * v, -0.010, 0.325)); hy = (griff - ell).normalized(); hx = Vector((1, 0, 0)); hx = (hx - hy * hx.dot(hy)).normalized(); hz = hx.cross(hy)
    # Spielachsen (x rechts, y oben, z hinten) ↔ hier (−x, z, y): Faust-z zeigt im Spiel zum Piloten hin
    if hz.y < 0: hz = -hz; hx = -hx
    o.matrix_world = Matrix((( hx.x, hy.x, hz.x, griff.x), (hx.y, hy.y, hz.y, griff.y), (hx.z, hy.z, hz.z, griff.z), (0, 0, 0, 1)))
leib.hide_render = True
for n in [q for q in ("AugeL", "AugeR") if q in bpy.data.objects]: bpy.data.objects.remove(bpy.data.objects[n])      # hinter der dunklen Brille nicht zu sehen
bpy.ops.wm.save_as_mainfile(filepath=arg[0], compress=True)
if len(arg) > 1:
    kam = buehne(900, 900, 32)
    for o, n, f, r in ((F, "Haut", (0.58, 0.36, 0.26), 0.55), (J, "Jacke", (0.03, 0.10, 0.22), 0.6), (H, "Helm", (0.8, 0.78, 0.72), 0.25), (B, "Glas", (0.02, 0.03, 0.04), 0.08), (R, "Glas", (0.02, 0.03, 0.04), 0.3), (T, "Tuch", (0.55, 0.14, 0.05), 0.9), (Gu, "Gurt", (0.03, 0.03, 0.03), 0.8), (FL, "Handschuh", (0.05, 0.055, 0.06), 0.7), (FR, "Handschuh", (0.05, 0.055, 0.06), 0.7)):
        o.data.materials.clear(); o.data.materials.append(stoff(n + o.name, f, r))
    a = MK @ Vector((0, -0.05, 1.64)); bild(kam, a + Vector((-0.55, -0.95, 0.1)), a + Vector((0, 0, -0.03)), arg[1] + "/k1.png", 60); bild(kam, a + Vector((-1.1, -0.05, 0.05)), a + Vector((0, 0, -0.03)), arg[1] + "/k2.png", 60)
    bild(kam, a + Vector((0.7, 1.1, 0.25)), a + Vector((0, 0, -0.08)), arg[1] + "/k3.png", 55); g = FL.matrix_world.translation; bild(kam, g + Vector((0.12, -0.42, 0.06)), g + Vector((0, 0, -0.03)), arg[1] + "/k4.png", 60)
