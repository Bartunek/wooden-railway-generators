"""Gives split_touching small shapes with known answers. Usage: python check_split.py import_train.py"""
import json
import sys

import bpy
from mathutils import Vector

with open(sys.argv[1], encoding="utf-8") as file:
    script = {"__name__": "import_train", "__file__": sys.argv[1]}
    exec(compile(file.read(), sys.argv[1], "exec"), script)

QUADS = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]


def cubes(*corners):
    """Unit cubes with outward faces. Shared corners are repeated, as in an STL."""
    points, faces = [], []
    for corner in corners:
        start = len(points)
        points += [Vector(corner) + Vector((i & 1, i >> 1 & 1, i >> 2 & 1)) for i in range(8)]
        for a, b, c, d in QUADS:
            faces += [(start + a, start + b, start + c), (start + a, start + c, start + d)]
    return points, faces


def report(points, faces):
    points, faces, split, wrong = script["split_touching"](points, faces)
    # Counted by position, as a slicer sees the file
    edges = {}
    for face in faces:
        spots = [tuple(round(v, 5) for v in points[i]) for i in face]
        for k in range(3):
            edge = tuple(sorted((spots[k], spots[(k + 1) % 3])))
            edges[edge] = edges.get(edge, 0) + 1
    volume = sum(points[a].dot(points[b].cross(points[c])) for a, b, c in faces) / 6
    return {"split": split, "wrong": wrong, "over": sum(1 for n in edges.values() if n > 2), "volume": volume}


points, faces = cubes((0, 0, 0))
print(json.dumps({
    "edge": report(*cubes((0, 0, 0), (1, 1, 0))),
    "corner": report(*cubes((0, 0, 0), (1, 1, 1))),
    "single": report(points, faces),
    "open": report(points, faces[1:]),
}))
