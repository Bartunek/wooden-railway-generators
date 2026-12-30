"""Runs import_whole_layout.py the way Blender's Text Editor does and reports where every piece is. Usage: python check_blender_layout.py FOLDER OUT"""
import json
import os
import sys

import bpy
from mathutils import Vector

folder, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
path = os.path.join(folder, "import_whole_layout.py")
text = bpy.data.texts.load(path)
exec(compile(text.as_string(), path, "exec"), {"__name__": "__main__", "__file__": path})
bpy.context.view_layer.update()
result = []
for root in [o for o in bpy.context.scene.objects if "track_side" in o]:
    zones = [[z["track_zone"], list(z.matrix_world.translation)] for o in root.children for z in o.children if z.get("track_zone")]
    corners = [o.matrix_world @ v.co for o in root.children if o.type == "MESH" for v in o.data.vertices]
    result.append({"zones": zones, "min": [min(c[k] for c in corners) for k in range(3)], "max": [max(c[k] for c in corners) for k in range(3)]})
with open(out, "w", encoding="utf-8") as file:
    json.dump(result, file)
for name in ("TRACK_OT_export_stl", "TRACK_PT_panel"):
    bpy.utils.unregister_class(getattr(bpy.types, name))
