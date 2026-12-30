# Imports a whole layout into Blender (4.2 LTS or newer, also 5.x): every piece in its place.
#
# How to use it: unpack the zip, open this file in Blender's Text Editor and press Run Script.
# Keep it next to layout.json and the pieces' folders.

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
        if os.path.isfile(os.path.join(folder, "layout.json")):
            return folder
    raise RuntimeError("layout.json was not found. Keep import_whole_layout.py in the unpacked folder and open it from there.")


def main():
    folder = folder_of_this_script()
    with open(os.path.join(folder, "layout.json"), encoding="utf-8") as file:
        places = json.load(file)["pieces"]
    for place in places:
        path = os.path.join(folder, place["folder"])
        with open(os.path.join(path, "import_track.py"), encoding="utf-8") as file:
            script = {"__name__": "import_track", "__file__": os.path.join(path, "import_track.py")}
            exec(compile(file.read(), script["__file__"], "exec"), script)
        script["register"]()
        script["build"](path, place)
    print(f"Whole layout imported: {len(places)} pieces")


if __name__ == "__main__":
    main()
