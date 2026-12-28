# 3_jacke.py – Jacke: Oberkörper und Arme aus dem Körper in Flughaltung schneiden, etwas zu groß machen und als Stoff fallen lassen (Schwerkraft wie im Flug).
# Aufruf: blender -b --factory-startup <haltung.blend> --python 3_jacke.py -- <ziel.blend> [bilderordner]
import bpy, sys, os, bmesh, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemein import *
arg = sys.argv[sys.argv.index("--") + 1:]; sc = bpy.context.scene; K = bpy.data.objects["Koerper"]; G = GELENK
steh = [v.co.copy() for v in K.data.vertices]                                  # stehend: hier lassen sich die Schnittlinien einfach angeben
m = bpy.data.meshes.new_from_object(K.evaluated_get(bpy.context.evaluated_depsgraph_get()), preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get()); m.transform(K.matrix_world); m.name = "KoerperFlug"
leib = bpy.data.objects.new("KoerperFlug", m); sc.collection.objects.link(leib)
for g in K.vertex_groups: leib.vertex_groups.new(name=g.name)
ua = (G["hand"] - G["ellbogen"]).normalized(); ul = (G["hand"] - G["ellbogen"]).length
def drin(p):
    q = Vector((abs(p.x), p.y, p.z)); s = (q - G["ellbogen"]).dot(ua)
    if q.x > 0.24 and s > 0.05: return s < ul - 0.005                          # Ärmel bis zum Handgelenk
    if q.x > 0.21 and q.z < 0.97: return False
    return q.z > 0.955 and q.z < (1.535 - 0.35 * max(0, -p.y - 0.01) if q.x < 0.10 else 9)
# Jackenkörper: Körper aufblasen, gleichmäßig neu vernetzen, Muskeln glätten (bleibt mindestens 6 mm vor der Haut), dann zuschneiden
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
J = leib.copy(); J.data = m.copy(); J.name = "Jacke"; J.data.name = "Jacke"; sc.collection.objects.link(J)
kd = KDTree(len(m.vertices)); [kd.insert(v.co, v.index) for v in m.vertices]; kd.balance(); haut = BVHTree.FromPolygons([v.co for v in m.vertices], [tuple(q.vertices) for q in m.polygons])
bm = bmesh.new(); bm.from_mesh(J.data); bm.normal_update()
for v in bm.verts: v.co += v.normal * 0.012
bmesh.ops.delete(bm, geom=[v for v in bm.verts if steh[v.index].z < 0.80 or steh[v.index].z > 1.60], context="VERTS"); bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0); bm.to_mesh(J.data); bm.free()
aktiv(J); J.data.remesh_voxel_size = 0.0085; J.data.use_remesh_fix_poles = True; bpy.ops.object.voxel_remesh(); print("Q neu vernetzt", len(J.data.vertices))
bm = bmesh.new(); bm.from_mesh(J.data)
for runde in range(5):
    for _ in range(9): bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for v in bm.verts:
        o, n, i, d = haut.find_nearest(v.co); ab = (v.co - o).dot(n); soll = 0.016
        if ab < soll: v.co += n * (soll - ab)
bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not drin(steh[kd.find(v.co)[1]])], context="VERTS")
teile = []; offen = set(bm.verts)                                                # lose Reste weg, nur das größte Stück bleibt
while offen:
    st = [offen.pop()]; t0 = [st[0]]
    while st:
        for e in st.pop().link_edges:
            for w in e.verts:
                if w in offen: offen.discard(w); st.append(w); t0.append(w)
    teile.append(t0)
teile.sort(key=len); [bmesh.ops.delete(bm, geom=x, context="VERTS") for x in teile[:-1]]
for _ in range(12): bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if v.is_boundary], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
bm.to_mesh(J.data); bm.free(); print("Q Jacke", len(J.data.vertices))
for g in list(J.vertex_groups): J.vertex_groups.remove(g)
for p in J.data.polygons: p.use_smooth = True
fest = J.vertex_groups.new(name="fest"); bm = bmesh.new(); bm.from_mesh(J.data); fest.add([v.index for v in bm.verts if v.is_boundary], 1.0, "REPLACE"); bm.free()
# Körper als Hindernis, Stoff leicht zu weit
aktiv(leib); bpy.ops.object.modifier_add(type="COLLISION"); leib.collision.thickness_outer = 0.004; leib.collision.thickness_inner = 0.02; leib.collision.cloth_friction = 12
aktiv(J); bpy.ops.object.modifier_add(type="CLOTH"); c = J.modifiers["Cloth"].settings; k = J.modifiers["Cloth"].collision_settings
c.quality = 7; c.mass = 0.22; c.tension_stiffness = c.compression_stiffness = 22; c.shear_stiffness = 7; c.bending_stiffness = 2.2; c.tension_damping = c.compression_damping = 6; c.bending_damping = 0.6; c.air_damping = 2
c.shrink_min = -0.055; c.vertex_group_mass = "fest"; c.pin_stiffness = 0.6
k.collision_quality = 3; k.distance_min = 0.004; k.use_self_collision = True; k.self_distance_min = 0.003; k.self_friction = 6
sc.frame_start = 1; sc.frame_end = 45; J.modifiers["Cloth"].point_cache.frame_end = 45; t0 = time.time()
for f in range(1, 46): sc.frame_set(f)
print("Q Stoff", round(time.time() - t0), "s")
fertig = bpy.data.meshes.new_from_object(J.evaluated_get(bpy.context.evaluated_depsgraph_get()), preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get()); J.modifiers.clear(); J.data = fertig; J.data.name = "Jacke"
leib.modifiers.clear(); sc.frame_set(1); K.hide_render = K.hide_viewport = True
bpy.ops.wm.save_as_mainfile(filepath=arg[0], compress=True)
if len(arg) > 1:
    kam = buehne(900, 900, 24); leib.data.materials.append(stoff("Haut", (0.55, 0.36, 0.26))); J.data.materials.append(stoff("Jacke", (0.03, 0.10, 0.22), 0.6)); z = HUEFTE + Vector((0, 0.12, 0.42))
    bild(kam, z + Vector((-1.5, -0.7, 0.2)), z, arg[1] + "/j1.png"); bild(kam, z + Vector((0.5, -1.6, 0.3)), z, arg[1] + "/j2.png"); bild(kam, z + Vector((0.9, 1.4, 0.5)), z, arg[1] + "/j3.png")
