"""Runs several import scripts in one scene, as Blender's Text Editor does. Usage: python check_blender_train.py OUT SCRIPT..."""
import json
import os
import sys

import bpy
from mathutils import Vector

out = sys.argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
for path in sys.argv[2:]:
    text = bpy.data.texts.load(path)
    exec(compile(text.as_string(), path, "exec"), {"__name__": "__main__", "__file__": path})
bpy.context.view_layer.update()

scene = bpy.context.scene
roots = [o for o in scene.objects if "train_length" in o]
result = {"stray": [o.name for o in scene.collection.objects], "roots": [], "wires": sorted({tuple(round(c, 2) for c in o.color) for o in scene.objects if o.get("train_zone")}),
          "shading": [s.shading.wireframe_color_type for screen in bpy.data.screens for a in screen.areas for s in a.spaces if s.type == "VIEW_3D"],
          "loose": [o.name for o in scene.objects if o.parent is None and o not in roots]}
for root in roots:
    bodies = {}
    for o in root.children:
        corners = [o.matrix_world @ Vector(c) for c in o.bound_box]
        bodies[o["train_body"]] = [[min(c[k] for c in corners) for k in range(3)], [max(c[k] for c in corners) for k in range(3)]]
    zones = [z for o in root.children for z in o.children if z.get("train_zone")]
    # Markers must have moved with their vehicle.
    result["roots"].append({"name": root.name, "bodies": bodies, "zones": len(zones), "zone_x": [min((z.matrix_world.translation.x for z in zones), default=0), max((z.matrix_world.translation.x for z in zones), default=0)]})
stl = os.path.join(os.path.dirname(out), "stl")
bpy.ops.train.export_stl(directory=stl)
result["stl"] = sorted(os.listdir(stl))
with open(out, "w", encoding="utf-8") as file:
    json.dump(result, file)
for name in ("TRAIN_OT_export_stl", "TRAIN_PT_panel"):
    bpy.utils.unregister_class(getattr(bpy.types, name))
