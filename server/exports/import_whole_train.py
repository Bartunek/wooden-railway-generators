# Imports a whole train into Blender (4.2 LTS or newer, also 5.x): every vehicle in order, coupled face to face.
#
# How to use it: unpack the zip, open this file in Blender's Text Editor and press Run Script.
# Keep it next to train-order.json and the vehicles' folders.

import json
import os

import bpy


def folder_of_this_script():
    candidates = []
    text = getattr(getattr(bpy.context, "space_data", None), "text", None)
    for item in [text, *bpy.data.texts]:
        if item is not None and item.filepath:
            candidates.append(os.path.dirname(bpy.path.abspath(item.filepath)))
    if "__file__" in globals():
        candidates.append(os.path.dirname(os.path.abspath(__file__)))
        candidates.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    for folder in candidates:
        if os.path.isfile(os.path.join(folder, "train-order.json")):
            return folder
    raise RuntimeError("train-order.json was not found. Keep import_whole_train.py in the unpacked folder and open it from there.")


def main():
    folder = folder_of_this_script()
    with open(os.path.join(folder, "train-order.json"), encoding="utf-8") as file:
        order = json.load(file)["folders_from_front"]
    for vehicle in order:
        path = os.path.join(folder, vehicle)
        with open(os.path.join(path, "import_train.py"), encoding="utf-8") as file:
            script = {"__name__": "import_train", "__file__": os.path.join(path, "import_train.py")}
            exec(compile(file.read(), script["__file__"], "exec"), script)
        script["register"]()
        # Each vehicle goes behind the last one in the scene.
        script["build"](path)
    print(f"Whole train imported: {len(order)} vehicles")


if __name__ == "__main__":
    main()
