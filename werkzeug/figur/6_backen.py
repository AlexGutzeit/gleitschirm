# 6_backen.py – aus der feinen Figur das Spielmodell machen: leichte Netze mit gemeinsamem Bildatlas, Farbe × Umgebungsschatten und Falten (Normalen) gebacken.
# Aufruf: blender -b <gurtzeug.blend> --python 6_backen.py -- <ausgabeordner> [Bildgröße]
# Ergebnis: pilot.bin (Kopf JSON + Daten, siehe unten), farbe.png, relief.png (danach mit 7_bilder.py zu WebP).
import bpy, sys, os, bmesh, math, json, struct, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemein import *
from mathutils.kdtree import KDTree
arg = sys.argv[sys.argv.index("--") + 1:]; AUS = arg[0]; GR = int(arg[1]) if len(arg) > 1 else 2048; os.makedirs(AUS, exist_ok=True)
sc = bpy.context.scene; D = bpy.data.objects; MITTE = HUEFTE - SPIEL_BECKEN; arm = D["Skelett"]; K = D["Koerper"]; leib = D["KoerperFlug"]
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.use_denoising = False
if not sc.world: sc.world = bpy.data.worlds.new("w")
# ------------------------------------------------------------ Farben der feinen Netze (Masken aus gemerkten Lagen, dadurch scharfe Kanten)
def farbstoff(name, grund, masken=()):
    """masken: [(Ausdruck-Funktion(N) → Socket 0…1, Farbe)], spätere liegen oben"""
    m = bpy.data.materials.new(name); m.use_nodes = True; T = m.node_tree; b = T.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = 1
    class N:
        def attr(s, n, vek=False): a = T.nodes.new("ShaderNodeAttribute"); a.attribute_name = n; return a.outputs["Vector" if vek else "Fac"]
        def xyz(s, v): q = T.nodes.new("ShaderNodeSeparateXYZ"); T.links.new(v, q.inputs[0]); return q.outputs
        def m(s, op, *w):
            q = T.nodes.new("ShaderNodeMath"); q.operation = op
            for i, x in enumerate(w):
                if isinstance(x, (int, float)): q.inputs[i].default_value = x
                else: T.links.new(x, q.inputs[i])
            return q.outputs[0]
        def weich(s, x, a, b): q = T.nodes.new("ShaderNodeMapRange"); q.interpolation_type = "SMOOTHSTEP"; T.links.new(x, q.inputs[0]); q.inputs[1].default_value = a; q.inputs[2].default_value = b; return q.outputs[0]
        def und(s, *w):
            r = w[0]
            for x in w[1:]: r = s.m("MULTIPLY", r, x)
            return r
    n = N(); rgb = T.nodes.new("ShaderNodeRGB"); rgb.outputs[0].default_value = (*grund, 1); jetzt = rgb.outputs[0]
    for f, farbe in masken:
        mx = T.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; T.links.new(f(n), mx.inputs[0]); T.links.new(jetzt, mx.inputs[6]); mx.inputs[7].default_value = (*farbe, 1); jetzt = mx.outputs[2]
    T.links.new(jetzt, b.inputs["Base Color"]); return m
def setze(o, *mats): o.data.materials.clear(); [o.data.materials.append(m) for m in mats]
R = lambda n: n.xyz(n.attr("ruhe", True)); betrag = lambda n, x: n.m("ABSOLUTE", x)
grau = lambda g: (g, g, g)
jacke = farbstoff("F_Jacke", grau(0.80), [
    (lambda n: (lambda r: n.weich(n.m("ADD", r[2], n.m("MULTIPLY", betrag(n, r[0]), 0.20)), 1.4100, 1.4115))(R(n)), grau(0.30)),                                   # Schulterpasse dunkler
    (lambda n: (lambda r: n.und(n.weich(n.m("ADD", r[2], n.m("MULTIPLY", betrag(n, r[0]), 0.20)), 1.4020, 1.4030), n.m("SUBTRACT", 1, n.weich(n.m("ADD", r[2], n.m("MULTIPLY", betrag(n, r[0]), 0.20)), 1.4080, 1.4090))))(R(n)), grau(0.95)),      # heller Keder darunter
    (lambda n: (lambda r: n.und(n.m("SUBTRACT", 1, n.weich(betrag(n, r[0]), 0.0040, 0.0050)), n.weich(n.m("MULTIPLY", r[1], -1), 0.02, 0.03)))(R(n)), grau(0.10)),      # Reißverschluss
])
helm = farbstoff("F_Helm", grau(0.86), [
    (lambda n: (lambda r: n.und(n.weich(betrag(n, r[0]), 0.030, 0.0312), n.m("SUBTRACT", 1, n.weich(betrag(n, r[0]), 0.046, 0.0472)), n.weich(r[2], 1.70, 1.71)))(R(n)), grau(0.18)),
    (lambda n: (lambda r: n.und(n.m("SUBTRACT", 1, n.weich(n.m("SQRT", n.m("ADD", n.m("POWER", n.m("DIVIDE", r[0], 0.0085), 2), n.m("POWER", n.m("DIVIDE", n.m("ADD", r[1], 0.055), 0.026), 2))), 0.95, 1.05)), n.weich(r[2], 1.72, 1.721)))(R(n)), grau(0.03)),      # Lüftung vorn, Mitte, hinten
    (lambda n: (lambda r: n.und(n.m("SUBTRACT", 1, n.weich(n.m("SQRT", n.m("ADD", n.m("POWER", n.m("DIVIDE", n.m("SUBTRACT", betrag(n, r[0]), 0.060), 0.0065), 2), n.m("POWER", n.m("DIVIDE", n.m("ADD", r[1], 0.030), 0.030), 2))), 0.95, 1.05)), n.weich(r[2], 1.70, 1.701)))(R(n)), grau(0.03)),
    (lambda n: (lambda r: n.und(n.m("SUBTRACT", 1, n.weich(n.m("SQRT", n.m("ADD", n.m("POWER", n.m("DIVIDE", r[0], 0.0085), 2), n.m("POWER", n.m("DIVIDE", n.m("SUBTRACT", r[1], 0.030), 0.026), 2))), 0.95, 1.05)), n.weich(r[2], 1.72, 1.721)))(R(n)), grau(0.03)),
    (lambda n: n.m("SUBTRACT", 1, n.weich(n.attr("rand"), 0.0060, 0.0072)), grau(0.05))])
haut = farbstoff("F_Haut", (0.60, 0.36, 0.25), [
    (lambda n: (lambda r: n.m("MULTIPLY", n.und(n.m("SUBTRACT", 1, n.weich(r[2], 1.585, 1.615)), n.weich(n.m("MULTIPLY", r[1], -1), 0.0, 0.05)), 0.40))(R(n)), (0.26, 0.17, 0.14)),      # Bartschatten
    (lambda n: (lambda r: n.m("MULTIPLY", n.m("SUBTRACT", 1, n.weich(n.m("SQRT", n.m("ADD", n.m("POWER", n.m("DIVIDE", r[0], 0.026), 2), n.m("POWER", n.m("DIVIDE", n.m("SUBTRACT", r[2], 1.5865), 0.0085), 2))), 0.7, 1.1)), 0.75))(R(n)), (0.46, 0.20, 0.16))])      # Lippen
setze(D["Jacke"], jacke); setze(D["Helm"], helm); setze(D["Gesicht"], haut); setze(D["Halstuch"], farbstoff("F_Tuch", (0.50, 0.115, 0.030)))
for n in ("Brille",): setze(D[n], farbstoff("F_Glas", (0.012, 0.018, 0.026)))
for n in ("Buegel", "Helmgurt"): setze(D[n], farbstoff("F_" + n, grau(0.02)))
for n in ("FaustL", "FaustR"): setze(D[n], farbstoff("F_" + n, (0.060, 0.065, 0.073)))
setze(D["Gurte"], farbstoff("F_Gurte", (0.020, 0.021, 0.024)))
gz = D["Gurtzeug"]; idx = [p.material_index for p in gz.data.polygons]; setze(gz, farbstoff("F_g0", (0.050, 0.055, 0.066)), farbstoff("F_g1", (0.125, 0.137, 0.158), [(lambda n, x0=x0, br=br, ho=ho: (lambda x, h: n.und(n.m("GREATER_THAN", h, 0), n.m("LESS_THAN", n.attr("laenge"), 0.5), n.m("LESS_THAN", betrag(n, n.m("SUBTRACT", x, x0)), n.m("MULTIPLY", n.m("SUBTRACT", ho, h), br))))(n.m("MULTIPLY", n.m("SUBTRACT", n.attr("winkel"), math.pi), 0.20), n.m("SUBTRACT", 0.325, n.attr("laenge"))), f) for x0, br, ho, f in ((0.030, 0.62, 0.085, grau(0.40)), (-0.020, 0.62, 0.125, grau(0.85)))]), farbstoff("F_g2", (0.60, 0.125, 0.016)), farbstoff("F_g3", (0.024, 0.026, 0.030)))
for p, i in zip(gz.data.polygons, idx): p.material_index = i
# ------------------------------------------------------------ Ärmelbund: enge, gerade Manschette; der Handschuh darunter schmaler, damit nichts durch den Stoff sticht
for s in "LR":
    G = D["Faust" + s].matrix_world.translation; E = arm.pose.bones["unter" + s].head; ax = (E - G).normalized(); J = D["Jacke"]; MJ = J.matrix_world; MI = MJ.inverted(); nah = []
    for v in J.data.vertices:
        q = MJ @ v.co - G; l = q.dot(ax); r_ = q - ax * l
        if 0 < l < 0.20 and r_.length < 0.12: nah.append((v, l, r_))
    bund = min(l for _, l, _ in nah) + 0.010; mitte = sum((r_ for _, l, r_ in nah if l < bund + 0.03), Vector()) / max(1, sum(l < bund + 0.03 for _, l, _ in nah)); F = D["Faust" + s]; MF = F.matrix_world; FI = MF.inverted(); hand = [(v, q.dot(ax), q - ax * q.dot(ax)) for v in F.data.vertices for q in [MF @ v.co - G]]
    kern = [r_ for _, l, r_ in hand if abs(l - bund) < 0.012]; hm = sum(kern, Vector()) / len(kern); R0 = max((r_ - hm).length for r_ in kern) + 0.0035
    for v, l, r_ in nah:
        w = 1 - min(1, max(0, (l - bund) / 0.055)); w = w * w * (3 - 2 * w); ra = r_ - hm
        if ra.length < 1e-6: continue
        ziel = hm + ra.normalized() * (R0 + (0.0015 if l > bund + 0.006 else 0) + (min(ra.length, 0.06) - 0.045) * 0.06); v.co = MI @ (G + ax * max(l, bund) + r_.lerp(ziel, w))
    for v, l, r_ in hand:
        if l > bund + 0.003: v.co = FI @ (G + ax * l + hm + (r_ - hm) * (1 - 0.32 * min(1, (l - bund - 0.003) / 0.008)))
    J.data.update(); F.data.update(); print("Q Bund", s, round(bund, 3), "Halbmesser", round(R0, 3), len(nah))
# ------------------------------------------------------------ leichte Netze
def kopie(o, name): q = o.copy(); q.data = o.data.copy(); q.name = name; q.modifiers.clear(); sc.collection.objects.link(q); q.data.materials.clear(); return q
def bahnen(o, kippen, mindest):
    """Schnittkanten wie beim Schneidern: Flächen ähnlicher Richtung wachsen zu Bahnen zusammen, Bahnen unter `mindest` Fläche (Anteil) gehen in die Nachbarbahn mit der längsten gemeinsamen Kante über"""
    import heapq
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table(); bm.normal_update(); F = bm.faces; A = [f.calc_area() for f in F]; ganz = sum(A); von = [-1] * len(F); karte = []; g = math.cos(math.radians(kippen))
    for keim in sorted(range(len(F)), key=lambda i: -A[i]):
        if von[keim] >= 0: continue
        k = len(karte); summe = F[keim].normal * A[keim]; karte.append([keim]); von[keim] = k; heap = []
        def nachbarn(i):
            for e in F[i].edges:
                if len(e.link_faces) == 2:
                    for h in e.link_faces:
                        if von[h.index] < 0: heapq.heappush(heap, (1 - h.normal.dot(summe.normalized()) + 0.4 * (h.calc_center_median() - F[keim].calc_center_median()).length, h.index))
        nachbarn(keim)
        while heap:
            c, i = heapq.heappop(heap)
            if von[i] >= 0 or F[i].normal.dot(summe.normalized()) < g: continue
            von[i] = k; karte[k].append(i); summe += F[i].normal * A[i]; nachbarn(i)
    flaeche = {k: sum(A[i] for i in v) for k, v in enumerate(karte)}
    while True:
        klein = sorted((k for k in flaeche if flaeche[k] < mindest * ganz), key=lambda k: flaeche[k]); getan = False
        for k in klein:
            lang = {}
            for i in karte[k]:
                for e in F[i].edges:
                    for h in e.link_faces:
                        if von[h.index] != k: lang[von[h.index]] = lang.get(von[h.index], 0) + e.calc_length()
            if not lang: continue                                                                  # eigenes loses Teil
            z = max(lang, key=lang.get); karte[z] += karte[k]; flaeche[z] += flaeche.pop(k)
            for i in karte[k]: von[i] = z
            karte[k] = []; getan = True; break
        if not getan: break
    for e in bm.edges: e.seam = len(e.link_faces) != 2 or von[e.link_faces[0].index] != von[e.link_faces[1].index]
    bm.to_mesh(o.data); bm.free(); return len(flaeche)
def leichter(o, name, dreiecke, kippen=58, mindest=0.012, fein=None):
    q = kopie(o, name); aktiv(q); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.0002); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode="OBJECT")
    m = q.modifiers.new("d", "DECIMATE"); m.ratio = min(1, dreiecke / max(1, len(q.data.polygons)))
    if fein:                                                                                      # Stellen, die nah vor der Kamera liegen (Ärmelbund), weniger vereinfachen
        g = q.vertex_groups.new(name="fein"); [g.add([v.index], w, "REPLACE") for v in q.data.vertices for w in [fein(q.matrix_world @ v.co)] if w > 0]; m.vertex_group = "fein"; m.invert_vertex_group = True; m.vertex_group_factor = 6
    bpy.ops.object.modifier_apply(modifier="d")
    while q.data.uv_layers: q.data.uv_layers.remove(q.data.uv_layers[0])
    q.data.uv_layers.new(name="atlas"); zahl = bahnen(q, kippen, mindest); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.unwrap(method="MINIMUM_STRETCH", fill_holes=True, iterations=40, no_flip=True, margin=0.002); bpy.ops.object.mode_set(mode="OBJECT"); print("Q", name, zahl, "Bahnen")
    for p in q.data.polygons: p.use_smooth = True
    return q
def gurtzeugLeicht(o, du, dv, NU=88):
    N = len(o.data.vertices) // NU; bm = bmesh.new(); ringe = list(range(0, N - 1, dv)) + [N - 1]; spalten = list(range(NU // 2, NU + NU // 2, du)); V = [[bm.verts.new(o.data.vertices[k * NU + s % NU].co) for s in spalten] for k in ringe]; uv = bm.loops.layers.uv.new("atlas"); n = len(spalten)
    for a in range(len(ringe) - 1):
        for b in range(n):
            f = bm.faces.new((V[a][b], V[a + 1][b], V[a + 1][(b + 1) % n], V[a][(b + 1) % n]))
            for l, (x, y) in zip(f.loops, ((b, a), (b, a + 1), (b + 1, a + 1), (b + 1, a))): l[uv].uv = (x / n * 1.12, ringe[y] / (N - 1) * 1.77)
    for r, y in ((0, 0), (-1, 1.77)):
        ring = V[r]; f = bm.faces.new(ring if r == 0 else ring[::-1]); wo = {v: i for i, v in enumerate(ring)}                # Deckel: nimmt die Farbe seines Rands
        for l in f.loops: l[uv].uv = (wo[l.vert] / n * 1.12, y)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); m = bpy.data.meshes.new("LGurtzeug"); bm.to_mesh(m); bm.free(); q = bpy.data.objects.new("LGurtzeug", m); sc.collection.objects.link(q)
    for p in m.polygons: p.use_smooth = True
    return q
def amBund(p): d = min((p - D["Faust" + s].matrix_world.translation).length for s in "LR"); return min(1, max(0, (0.19 - d) / 0.05))
L = {"Gurtzeug": gurtzeugLeicht(gz, 4, 5), "Gurte": leichter(D["Gurte"], "LGurte", 1100), "Jacke": leichter(D["Jacke"], "LJacke", 5000, fein=amBund), "Helm": leichter(D["Helm"], "LHelm", 1500), "Gesicht": leichter(D["Gesicht"], "LGesicht", 2000), "Halstuch": leichter(D["Halstuch"], "LHalstuch", 500), "Brille": leichter(D["Brille"], "LBrille", 260),
     "Buegel": leichter(D["Buegel"], "LBuegel", 60), "Helmgurt": leichter(D["Helmgurt"], "LHelmgurt", 160), "FaustL": leichter(D["FaustL"], "LFaustL", 1000), "FaustR": leichter(D["FaustR"], "LFaustR", 1000)}
for n in ("Helm", "Brille", "Buegel"): L[n].data.set_sharp_from_angle(angle=math.radians(38))                       # harte Kanten an Schale und Glas
print("Q Dreiecke", {k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in L.items()})
# gemeinsamer Atlas: gleiche Bildpunktdichte, Gesicht, Helm und Hände etwas feiner, dann packen
aktiv(*L.values()); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode="OBJECT")
for n, f in (("Gesicht", 1.6), ("Helm", 1.25), ("FaustL", 1.25), ("FaustR", 1.25), ("Gurte", 0.8), ("Brille", 0.8)):
    for u in L[n].data.uv_layers[0].data: u.uv *= f
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(margin=0.0035, rotate=True, shape_method="CONCAVE"); bpy.ops.object.mode_set(mode="OBJECT")
WEISS = 0.984      # oberster Streifen des Bilds bleibt weiß: Farbfeld für einfarbige Teile (Tragegurte, Karabiner, Cockpit) im selben Zeichenaufruf
for o in L.values():
    for u in o.data.uv_layers[0].data: u.uv *= WEISS - 0.004
belegt = sum(abs(sum(a.x * b.y - b.x * a.y for a, b in zip(q, q[1:] + q[:1]))) / 2 for o in L.values() for p in o.data.polygons for q in [[o.data.uv_layers[0].data[i].uv for i in p.loop_indices]]); print("Q Atlas belegt", round(belegt, 2))
# ------------------------------------------------------------ backen
bilder = {k: bpy.data.images.new(k, GR, GR, alpha=False, float_buffer=False, is_data=(k != "farbe")) for k in ("farbe", "schatten", "relief")}
bilder["relief"].generated_color = (0.5, 0.5, 1, 1); bilder["farbe"].generated_color = (1, 0, 1, 1); bilder["schatten"].generated_color = (1, 0, 1, 1); mat = bpy.data.materials.new("Ziel"); mat.use_nodes = True; tx = mat.node_tree.nodes.new("ShaderNodeTexImage"); mat.node_tree.nodes.active = tx; [o.data.materials.append(mat) for o in L.values()]
hoch = [D[k] for k in L]
for o in bpy.data.objects: o.hide_render = not (o in hoch)
for name, o in L.items(): o.hide_render = False
B = sc.render.bake; B.use_selected_to_active = True; B.margin = max(6, GR // 200); B.margin_type = "EXTEND"; t0 = time.time()
for art, proben in (("farbe", 1), ("relief", 4), ("schatten", 48)):
    tx.image = bilder[art]; sc.cycles.samples = proben; erst = True
    for name, o in L.items():
        if art == "relief" and name == "Helm": continue                                       # glatte Schale
        for q in L.values(): q.hide_render = q is not o
        B.cage_extrusion = {"Gurtzeug": 0.030, "Jacke": 0.014, "Gurte": 0.004, "Brille": 0.002, "Helm": 0.006}.get(name, 0.005); B.max_ray_distance = B.cage_extrusion * 2.2; B.use_clear = False
        bpy.ops.object.select_all(action="DESELECT"); D[name].select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o
        if art == "farbe": bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=False)
        elif art == "relief": bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", use_clear=False)
        else: bpy.ops.object.bake(type="AO", use_clear=False)
    print("Q gebacken", art, round(time.time() - t0), "s")
def pix(b): a = np.empty(GR * GR * 4, np.float32); b.pixels.foreach_get(a); return a.reshape(GR, GR, 4)
def fuelle(a, runden=60):
    """Stellen, an denen kein Strahl traf (noch in der Grundfarbe Magenta), aus den Nachbarn auffüllen"""
    leer = (a[..., 0] > 0.97) & (a[..., 1] < 0.03) & (a[..., 2] > 0.97); print("Q leer", round(float(leer.mean()), 3))
    for _ in range(runden):
        if not leer.any(): break
        su = np.zeros_like(a[..., :3]); z = np.zeros(leer.shape, np.float32); voll = (~leer).astype(np.float32); f = a[..., :3] * voll[..., None]
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): su += np.roll(f, (dy, dx), (0, 1)); z += np.roll(voll, (dy, dx), (0, 1))
        neu = leer & (z > 0); a[neu, :3] = su[neu] / z[neu][:, None]; leer = leer & ~neu
    a[leer, :3] = 0.3; return a
fa, sa = fuelle(pix(bilder["farbe"])), fuelle(pix(bilder["schatten"]))[..., :1]
lin = np.where(fa[..., :3] <= 0.04045, fa[..., :3] / 12.92, ((np.maximum(fa[..., :3], 0) + 0.055) / 1.055) ** 2.4) if False else fa[..., :3]      # foreach_get liefert bei sRGB-Bildern die gespeicherten Werte (sRGB)
fa[..., :3] = np.clip(lin * (0.42 + 0.58 * np.clip(sa, 0, 1) ** 0.8), 0, 1); fa[..., 3] = 1; fa[int(WEISS * GR):] = 1; ra = pix(bilder["relief"]); steil = np.clip((0.80 - ra[..., 2]) / 0.12, 0, 1)[..., None]; ra[..., :3] = ra[..., :3] * (1 - steil) + np.array([0.5, 0.5, 1.0], np.float32) * steil      # tiefe Falten und Durchdringungen: lieber glatt als zerrissen
ra[int(WEISS * GR):] = (0.5, 0.5, 1, 1); bilder["relief"].pixels.foreach_set(ra.ravel()); bilder["relief"].update(); bilder["farbe"].pixels.foreach_set(fa.ravel()); bilder["farbe"].update()
for k in ("farbe", "relief"): bilder[k].filepath_raw = f"{AUS}/{k}.png"; bilder[k].file_format = "PNG"; bilder[k].save()
# ------------------------------------------------------------ Knochen und Gewichte
def S(v): return Vector((-v.x, v.z, v.y))                                                    # Blender-Richtung → Spielachsen
def SP(p): return S(p - MITTE)
KN = ["sitz", "rumpf", "kopf", "oberL", "unterL", "handL", "oberR", "unterR", "handR"]; P = arm.pose.bones; ZU = {"huefte": 0, "bauch": 1, "brust": 1, "hals": 1, "kopf": 2, "schulterL": 1, "schulterR": 1, "schenkelL": 0, "schenkelR": 0, "wadeL": 0, "wadeR": 0, "fussL": 0, "fussR": 0}
for s in "LR": ZU["ober" + s] = KN.index("ober" + s); ZU["unter" + s] = ZU["hand" + s] = KN.index("unter" + s)
kd = KDTree(len(leib.data.vertices)); [kd.insert(v.co, v.index) for v in leib.data.vertices]; kd.balance(); gn = [g.name for g in K.vertex_groups]
def gewicht(p):
    w = {}
    for co, i, d in kd.find_n(p, 6):
        for g in K.data.vertices[i].groups: k = ZU[gn[g.group]]; w[k] = w.get(k, 0) + g.weight / (d + 0.004)
    return w
def fest(k): return lambda p: {k: 1.0}
def gurtGewicht(p): q = SP(p); w = min(1, max(0, (q.y + 0.10) / 0.16)); vorn = abs(q.x) > 0.195; return {0: 1.0} if vorn else {0: 1 - w, 1: w}
def jackeGewicht(p): w = {k: v for k, v in gewicht(p).items() if k != 2}; return w or {1: 1.0}
WER = {"Gurtzeug": ("sitz", fest(0)), "Gurte": ("sitz", gurtGewicht), "Jacke": ("jacke", jackeGewicht), "Helm": ("helm", fest(2)), "Gesicht": ("kopf", lambda p: (lambda w: {2: w, 1: 1 - w})(min(1, max(0, (SP(p).y - 0.225) / 0.06)))), "Halstuch": ("kopf", lambda p: (lambda w: {2: w, 1: 1 - w})(min(1, max(0, (SP(p).y - 0.215) / 0.05)))),
       "Brille": ("brille", fest(2)), "Buegel": ("brille", fest(2)), "Helmgurt": ("kopf", fest(2)), "FaustL": ("sitz", fest(5)), "FaustR": ("sitz", fest(8))}
GRUPPEN = ["sitz", "jacke", "helm", "kopf", "brille"]
def ausgeben(netze, datei, extra, um={}):
    kopf = {"gruppen": {}, **extra}; daten = bytearray(); V = {g: [[], [], [], [], [], []] for g in GRUPPEN}
    for name, o in netze.items():
        g, wf = WER[name]; g = um.get(g, g); pos, nor, uv, ki, kw, ix = V[g]; m = o.data; m.calc_loop_triangles(); cn = m.corner_normals; ul = m.uv_layers[0].data; da = {}; W = [None] * len(m.vertices); M = o.matrix_world; MN = M.to_3x3().inverted().transposed()
        for t in m.loop_triangles:
            for vi, li in zip(t.vertices, t.loops):
                u = ul[li].uv; nn = cn[li].vector; key = (vi, round(u.x * 8192), round(u.y * 8192), *(round(c * 20) for c in nn)); j = da.get(key)
                if j is None:
                    j = da[key] = len(pos); p = M @ m.vertices[vi].co; pos.append(SP(p)); nor.append(S(MN @ nn).normalized()); uv.append((u.x, u.y))
                    if W[vi] is None:
                        w = sorted(wf(p).items(), key=lambda x: -x[1])[:4]; su = sum(x[1] for x in w) or 1; w = [(k, round(x / su * 255)) for k, x in w]; w[0] = (w[0][0], w[0][1] + 255 - sum(x[1] for x in w)); W[vi] = w + [(0, 0)] * (4 - len(w))
                    ki.append([x[0] for x in W[vi]]); kw.append([x[1] for x in W[vi]])
                ix.append(j)
    for g, (pos, nor, uv, ki, kw, ix) in V.items():
        if not ix: continue
        n = len(pos); assert n < 65536; e = {"ecken": n, "index": len(ix), "ab": len(daten)}
        for a, t, f in ((np.array(pos) * 20000, "<i2", 1), (np.hstack([np.array(nor) * 32767, np.zeros((n, 1))]), "<i2", 1), (np.array(uv) * 65535, "<u2", 1), (np.array(ki), "u1", 1), (np.array(kw), "u1", 1), (np.array(ix), "<u2", 1)):
            b = np.round(a).astype(t).tobytes(); daten += b + b"\0" * (-len(b) % 4)
        kopf["gruppen"][g] = e
    j = json.dumps(kopf, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    with open(datei, "wb") as f: f.write(struct.pack("<4sI", b"GSP1", len(j)) + j + daten)
    print("Q", os.path.basename(datei), os.path.getsize(datei), {g: (len(v[0]), len(v[5]) // 3) for g, v in V.items()})
r = lambda v: [round(x, 5) for x in v]
arme = {}
for s in "LR":
    q = "L" if s == "L" else "R"; griff = D["Faust" + s].matrix_world; arme[s] = {"schulter": r(SP(P["ober" + s].head)), "ellbogen": r(SP(P["unter" + s].head)), "griff": r(SP(griff.translation)), "hand": [r(S(griff.to_3x3().col[i])) for i in range(3)]}
auge = SP((arm.matrix_world @ P["kopf"].matrix @ P["kopf"].bone.matrix_local.inverted()) @ Vector((0, -0.129, 1.663))); extra = {"knochen": KN, "maßstab": 20000, "arme": arme, "auge": r(auge), "nacken": r(SP(P["kopf"].head)), "becken": r(SP(HUEFTE))}
ausgeben(L, AUS + "/pilot.bin", extra); print("Q", extra)
# Fassung für Mitflieger: dieselben Bilder, gut ein Fünftel der Dreiecke
fern = {}
for name, o in L.items():
    if name in ("Buegel", "Helmgurt"): continue
    q = o.copy(); q.data = o.data.copy(); q.name = "Fern" + name; sc.collection.objects.link(q); aktiv(q); m = q.modifiers.new("t", "TRIANGULATE"); bpy.ops.object.modifier_apply(modifier="t"); m = q.modifiers.new("d", "DECIMATE"); m.ratio = {"Gurtzeug": 0.24, "Gurte": 0.12, "Jacke": 0.17, "Helm": 0.14, "Gesicht": 0.10, "FaustL": 0.10, "FaustR": 0.10}.get(name, 0.2); bpy.ops.object.modifier_apply(modifier="d"); fern[name] = q
ausgeben(fern, AUS + "/pilot-fern.bin", extra, {"brille": "kopf"})
bpy.ops.wm.save_as_mainfile(filepath=AUS + "/fertig.blend", compress=True)
