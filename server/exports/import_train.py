# Imports a vehicle from the train generator into Blender (4.2 LTS or newer, also 5.x).
#
# How to use it: unpack the zip, open this file in Blender's Text Editor and press Run Script.
# Keep it in the same folder as model.glb and train.json. Nothing is installed.
# Command line: blender --python import_train.py
#
# The scene works in mm: 1 Blender unit = 1 mm.
# Run it again, or run the one of another vehicle, and that vehicle is coupled behind the last one.
# Afterwards the sidebar of the 3D view (key N) has a "Train" tab with the STL export.

import json
import math
import os
import re
import struct

import bpy
import bmesh  # after bpy, which provides it when Blender runs as a Python module
from bpy.props import BoolProperty, StringProperty
from mathutils import Euler, Matrix, Vector

LOCKED = "Do not sculpt"
ROLE_NAMES = {
    "body": "Body", "chassis": "Chassis", "wheel": "Wheels", "axle": "Axles", "magnet": "Magnets",
    "screw": "Screws", "detail": "Details", "cargo": "Cargo",
}
# Parts that are meant to be reshaped. The others carry the fits.
ORGANIC = {"body", "detail", "cargo"}


def folder_of_this_script():
    """The folder with model.glb: works from the Text Editor, the command line and Python."""
    candidates = []
    space = getattr(bpy.context, "space_data", None)
    text = getattr(space, "text", None)
    if text is not None and text.filepath:
        candidates.append(os.path.dirname(bpy.path.abspath(text.filepath)))
    if "__file__" in globals():
        candidates.append(os.path.dirname(os.path.abspath(__file__)))
        # In the Text Editor __file__ can be "file.blend/import_train.py".
        candidates.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    for text in bpy.data.texts:
        if text.filepath:
            candidates.append(os.path.dirname(bpy.path.abspath(text.filepath)))
    if bpy.data.filepath:
        candidates.append(os.path.dirname(bpy.data.filepath))
    for folder in candidates:
        if os.path.isfile(os.path.join(folder, "model.glb")) and os.path.isfile(os.path.join(folder, "train.json")):
            return folder
    raise RuntimeError("model.glb and train.json were not found. Keep import_train.py in the unpacked folder and open it from there.")


def set_units(scene):
    units = scene.unit_settings
    units.system = "METRIC"
    units.scale_length = 0.001
    units.length_unit = "MILLIMETERS"
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                for space in area.spaces:
                    if space.type == "VIEW_3D":
                        space.clip_start = 0.1
                        space.clip_end = 10000
                        # Shows the red of the markers.
                        space.shading.wireframe_color_type = "OBJECT"


def hide_start_cube():
    """Blender's untouched start cube would sit inside the vehicle. It is hidden, not deleted."""
    cube = bpy.data.objects.get("Cube")
    if cube is not None and cube.type == "MESH" and len(cube.data.vertices) == 8 and cube.location.length < 1e-6 and max(cube.dimensions) <= 2.0001:
        cube.hide_viewport = cube.hide_render = True


def new_collection(name, parent):
    collection = bpy.data.collections.new(name)
    parent.children.link(collection)
    return collection


def move_to(obj, collection):
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    collection.objects.link(obj)


def import_meshes(path, names):
    """Loads the GLB and returns {body name: object} with meshes in mm, in vehicle coordinates."""
    # The importer converts metres with the scene's unit scale, so start from a known one.
    bpy.context.scene.unit_settings.scale_length = 1.0
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    added = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    to_mm = Matrix.Scale(1000.0, 4)
    bodies = {}
    for obj in added:
        if obj.type != "MESH":
            continue
        world = to_mm @ obj.matrix_world
        obj.parent = None
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        obj.data.transform(world)
        obj.matrix_world = Matrix.Identity(4)
        # Blender adds .001 to names that the scene already holds.
        name = obj.name if obj.name in names else re.sub(r"\.\d+$", "", obj.name)
        if name in bodies or name not in names:
            raise RuntimeError(f"model.glb and train.json do not belong together: {obj.name}")
        bodies[name] = obj
    for obj in added:
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)
    return bodies


def prepare(obj, organic):
    """Makes one closed mesh with its origin in the middle and shading that suits further modelling."""
    mesh = obj.data
    if mesh.has_custom_normals:
        with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    # A GLB repeats the corners along every sharp edge. Join them, or the surface falls apart when it is edited.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0002)
    bmesh.ops.dissolve_degenerate(bm, dist=0.00001, edges=bm.edges[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=math.radians(30))

    corners = [Vector(c) for c in obj.bound_box]
    middle = sum(corners, Vector()) / 8
    mesh.transform(Matrix.Translation(-middle))
    obj.location = middle
    mesh.update()

    if organic:
        # Both are switched off, so the exact shape stays until you want them.
        bevel = obj.modifiers.new("Soft edges", "BEVEL")
        bevel.width = 0.6
        bevel.segments = 3
        bevel.limit_method = "ANGLE"
        bevel.angle_limit = math.radians(30)
        remesh = obj.modifiers.new("Even mesh for sculpting", "REMESH")
        remesh.mode = "VOXEL"
        remesh.voxel_size = 0.4
        remesh.use_smooth_shade = True
        for modifier in (bevel, remesh):
            modifier.show_viewport = False
            modifier.show_render = False


def zone_mesh(name, diameter, length):
    """A wire cylinder along Z."""
    count = 24
    ring = [(diameter / 2 * math.cos(2 * math.pi * i / count), diameter / 2 * math.sin(2 * math.pi * i / count)) for i in range(count)]
    points = [(x, y, z) for z in (-length / 2, length / 2) for x, y in ring]
    edges = [(k * count + i, k * count + (i + 1) % count) for k in (0, 1) for i in range(count)]
    edges += [(i, count + i) for i in range(0, count, 6)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, edges, [])
    return mesh


def add_zones(zones, collection, objects):
    for zone in zones:
        name = f"{zone['body']}: {zone['kind'].replace('-', ' ')}"
        obj = bpy.data.objects.new(name, zone_mesh(name, zone["diameter"], zone["length"]))
        collection.objects.link(obj)
        turn = Vector((0, 0, 1)).rotation_difference(Vector(zone["axis"]))
        world = Matrix.Translation(Vector(zone["centre"])) @ turn.to_matrix().to_4x4()
        part = objects.get(zone["body"])
        if part is not None:
            obj.parent = part
            obj.matrix_parent_inverse = part.matrix_world.inverted()
        obj.matrix_world = world
        obj.display_type = "WIRE"
        obj.color = (1.0, 0.03, 0.03, 1.0)
        obj.show_in_front = True
        obj.hide_render = True
        obj.hide_select = True
        obj.lock_location = obj.lock_rotation = obj.lock_scale = (True, True, True)
        obj["train_zone"] = zone["kind"]
        obj["note"] = zone.get("note", "")


def last_rear(scene):
    """X of the rear coupler face of the last vehicle in the scene, or None."""
    rears = [root.location.x - root["train_length"] / 2 for root in scene.objects if "train_length" in root]
    return min(rears) if rears else None


def build(folder):
    with open(os.path.join(folder, "train.json"), encoding="utf-8") as file:
        train = json.load(file)
    scene = bpy.context.scene
    if bpy.context.object is not None and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    rear = last_rear(scene)
    bodies = import_meshes(os.path.join(folder, "model.glb"), {body for part in train["parts"] for body in part["bodies"]})
    set_units(scene)
    hide_start_cube()
    top = new_collection(train["name"], scene.collection)
    root = bpy.data.objects.new(train["name"], None)
    root.empty_display_type = "ARROWS"
    root.empty_display_size = 15
    root["train_length"] = train["length"]
    top.objects.link(root)

    roles = {}
    objects = {}
    for part in train["parts"]:
        role = part["role"]
        if role not in roles:
            roles[role] = new_collection(ROLE_NAMES.get(role, role.title()), top)
        for index, body in enumerate(part["bodies"]):
            obj = bodies.pop(body)
            obj.name = body
            obj.data.name = body
            move_to(obj, roles[role])
            prepare(obj, role in ORGANIC)
            obj.parent = root
            obj["train_label"] = part["label"]
            obj["train_role"] = role
            obj["train_body"] = body
            obj["train_quantity"] = part["quantity"]
            # Copies of a part are printed from the first one.
            obj["train_print"] = bool(part["printable"] and index == 0)
            if part.get("print_rotation"):
                obj["train_print_rotation"] = part["print_rotation"]
            for slot in obj.material_slots:
                if slot.material is not None:
                    slot.material.name = f"{part['material'].title()} {part['color']}"
            objects[body] = obj
    if bodies:
        print("Bodies without a description:", ", ".join(bodies))

    bpy.context.view_layer.update()
    locked = new_collection(LOCKED, top)
    add_zones(train["zones"], locked, objects)
    locked.hide_select = True
    locked.color_tag = "COLOR_01"
    if rear is not None:
        # Couplers meet face to face.
        root.location.x = rear - train["length"] / 2
    bpy.context.view_layer.update()
    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    return objects


# ---------------------------------------------------------------- STL export

def write_stl(path, triangles):
    with open(path, "wb") as file:
        file.write(b"Train generator, mm".ljust(80, b" "))
        file.write(struct.pack("<I", len(triangles)))
        for a, b, c in triangles:
            normal = (b - a).cross(c - a)
            if normal.length > 0:
                normal.normalize()
            file.write(struct.pack("<12fH", *normal, *a, *b, *c, 0))


def safe_name(text):
    name = "".join(c if c.isascii() and c.isalnum() else "-" for c in text.lower())
    return "-".join(part for part in name.split("-") if part) or "part"


def export_parts(folder, lay_flat=True, only_selected=False):
    """Writes one STL in mm for each part you make, with all visible modifiers applied. Returns the file paths."""
    os.makedirs(folder, exist_ok=True)
    graph = bpy.context.evaluated_depsgraph_get()
    to_mm = bpy.context.scene.unit_settings.scale_length * 1000
    paths = []
    used = set()
    several = sum(1 for o in bpy.context.scene.objects if "train_length" in o) > 1
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or not obj.get("train_print") or (only_selected and not obj.select_get()):
            continue
        evaluated = obj.evaluated_get(graph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        matrix = Matrix.Scale(to_mm, 4) @ evaluated.matrix_world
        rotation = obj.get("train_print_rotation")
        if lay_flat and rotation is not None:
            matrix = Euler([math.radians(v) for v in rotation], "XYZ").to_matrix().to_4x4() @ matrix
        points = [matrix @ v.co for v in mesh.vertices]
        low = [min(p[k] for p in points) for k in range(3)]
        high = [max(p[k] for p in points) for k in range(3)]
        shift = Vector((-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -low[2])) if lay_flat else Vector()
        points = [p + shift for p in points]
        flipped = matrix.determinant() < 0
        triangles = []
        for triangle in mesh.loop_triangles:
            a, b, c = (points[i] for i in triangle.vertices)
            triangles.append((a, c, b) if flipped else (a, b, c))
        evaluated.to_mesh_clear()
        name = f"{safe_name(obj.get('train_label', obj.name))}-x{obj.get('train_quantity', 1)}"
        if several and obj.parent is not None:
            name = f"{safe_name(obj.parent.name)}-{name}"
        if name in used:
            name = f"{safe_name(obj.name)}-x{obj.get('train_quantity', 1)}"
        used.add(name)
        path = os.path.join(folder, f"{name}.stl")
        write_stl(path, triangles)
        paths.append(path)
    return paths


class TRAIN_OT_export_stl(bpy.types.Operator):
    """Write one STL in mm for every part you make, with your changes"""
    bl_idname = "train.export_stl"
    bl_label = "Export parts to STL (mm)"

    directory: StringProperty(subtype="DIR_PATH")
    lay_flat: BoolProperty(name="Print orientation", default=True, description="Turn every part onto its printing face")
    only_selected: BoolProperty(name="Selected parts only", default=False)

    def execute(self, context):
        paths = export_parts(bpy.path.abspath(self.directory), self.lay_flat, self.only_selected)
        self.report({"INFO"} if paths else {"WARNING"}, f"{len(paths)} STL files written to {self.directory}")
        return {"FINISHED"} if paths else {"CANCELLED"}

    def invoke(self, context, event):
        context.window_manager.fileselect_add(self)
        return {"RUNNING_MODAL"}


class TRAIN_PT_panel(bpy.types.Panel):
    bl_label = "Train"
    bl_idname = "TRAIN_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Train"

    def draw(self, context):
        layout = self.layout
        layout.operator(TRAIN_OT_export_stl.bl_idname, icon="EXPORT")
        column = layout.column(align=True)
        column.label(text="Red wires mark bores, pockets")
        column.label(text="and holes: keep them as they are.")


def register():
    for cls in (TRAIN_OT_export_stl, TRAIN_PT_panel):
        old = getattr(bpy.types, cls.__name__, None)
        if old is not None:
            bpy.utils.unregister_class(old)
        bpy.utils.register_class(cls)


def main():
    register()
    objects = build(folder_of_this_script())
    print(f"Train imported: {len(objects)} parts")
    return objects


if __name__ == "__main__":
    main()
