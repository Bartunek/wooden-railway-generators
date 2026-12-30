"""Switches the modifiers on, exports, and reports. Usage: python check_sculpt.py FOLDER OUT"""
import json
import os
import sys

import bpy

folder, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
path = os.path.join(folder, "import_train.py")
exec(compile(open(path, encoding="utf-8").read(), path, "exec"), {"__name__": "__main__", "__file__": path})
parts = [o for o in bpy.context.scene.objects if o.get("train_print") and any(m.type == "REMESH" for m in o.modifiers)]
result = {"parts": len(parts)}
for kind in ("REMESH", "BEVEL"):
    for o in parts:
        for m in o.modifiers:
            m.show_viewport = m.type == kind
    bpy.context.view_layer.update()
    target = os.path.join(os.path.dirname(out), kind.lower())
    os.makedirs(target, exist_ok=True)
    bpy.ops.train.export_stl(directory=target)
# A real hole cannot be repaired by the export.
import bmesh
for o in parts:
    for m in o.modifiers:
        m.show_viewport = False
bm = bmesh.new()
bm.from_mesh(parts[0].data)
bm.faces.ensure_lookup_table()
bmesh.ops.delete(bm, geom=bm.faces[:3], context="FACES")
bm.to_mesh(parts[0].data)
bm.free()
result["holed"] = parts[0]["train_label"]
os.makedirs(os.path.join(os.path.dirname(out), "holed"), exist_ok=True)
bpy.ops.train.export_stl(directory=os.path.join(os.path.dirname(out), "holed"))
with open(out, "w", encoding="utf-8") as file:
    json.dump(result, file)
for name in ("TRAIN_OT_export_stl", "TRAIN_PT_panel"):
    bpy.utils.unregister_class(getattr(bpy.types, name))
