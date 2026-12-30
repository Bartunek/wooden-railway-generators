"""Runs import_track.py the way Blender's Text Editor does and reports what is in the scene as JSON. Usage: python check_blender.py FOLDER OUT"""
import json
import os
import sys

import bpy
import bmesh
from mathutils import Vector

folder, out = sys.argv[1], sys.argv[2]
os.chdir(os.path.dirname(os.path.abspath(out)))
text = bpy.data.texts.load(os.path.join(folder, "import_track.py"))
exec(compile(text.as_string(), text.name, "exec"), {"__name__": "__main__"})

scene = bpy.context.scene
unit = scene.unit_settings
bpy.context.view_layer.update()
result = {"version": bpy.app.version_string, "units": [unit.system, unit.length_unit, unit.scale_length], "objects": {}, "zones": [], "collections": {}}
for collection in scene.collection.children_recursive:
    result["collections"][collection.name] = {"objects": sorted(o.name for o in collection.objects), "locked": collection.hide_select}
for obj in scene.objects:
    if obj.get("track_zone"):
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        middle = sum(corners, Vector()) / 8
        result["zones"].append({"name": obj.name, "kind": obj["track_zone"], "body": obj.parent.name, "middle": list(middle), "axis": list(obj.matrix_world.to_3x3() @ Vector((0, 0, 1))),
                                "size": list(obj.dimensions), "display": obj.display_type, "select": obj.hide_select, "polygons": len(obj.data.polygons)})
    elif obj.type == "MESH" and not obj.get("track_role"):
        assert obj.name == "Cube" and obj.hide_viewport, obj.name
    elif obj.type == "MESH":
        corners = [obj.matrix_world @ v.co for v in obj.data.vertices]
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        result["objects"][obj.name] = {
            "min": [min(c[k] for c in corners) for k in range(3)], "max": [max(c[k] for c in corners) for k in range(3)], "parent": obj.parent.name if obj.parent else None,
            "scale": list(obj.scale), "origin": list(obj.matrix_world.translation), "volume": bm.calc_volume(signed=True), "open": sum(1 for e in bm.edges if not e.is_manifold),
            "materials": [m.name for m in obj.data.materials], "modifiers": [[m.type, m.show_viewport] for m in obj.modifiers], "dimensions": list(obj.dimensions),
        }
        bm.free()

stl = os.path.join(os.path.dirname(os.path.abspath(out)), "stl")
os.makedirs(stl, exist_ok=True)
result["export"] = sorted(bpy.ops.track.export_stl(directory=stl))
# A change must reach the STL: make the first part 10 mm longer.
first = next(o for o in scene.objects if o.type == "MESH" and o.get("track_print"))
high = max(v.co.x for v in first.data.vertices)
for v in first.data.vertices:
    if v.co.x > high - 1:
        v.co.x += 10
first.data.update()
edited = os.path.join(os.path.dirname(os.path.abspath(out)), "edited")
os.makedirs(edited, exist_ok=True)
bpy.ops.track.export_stl(directory=edited)
result["first"] = first.name
with open(out, "w", encoding="utf-8") as file:
    json.dump(result, file)
# The bpy 4.2 module crashes at exit while any operator is registered, even a bare one. Blender itself does not.
for name in ("TRACK_OT_export_stl", "TRACK_PT_panel"):
    bpy.utils.unregister_class(getattr(bpy.types, name))
