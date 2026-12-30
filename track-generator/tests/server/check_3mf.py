"""Reads 3MF files with lib3mf, the reference reader, in strict mode. Usage: python check_3mf.py FILE..."""
import sys

import lib3mf

wrapper = lib3mf.get_wrapper()
for path in sys.argv[1:]:
    model = wrapper.CreateModel()
    reader = model.QueryReader("3mf")
    reader.SetStrictModeActive(True)
    reader.ReadFromFile(path)
    names = []
    objects = model.GetMeshObjects()
    while objects.MoveNext():
        mesh = objects.GetCurrentMeshObject()
        assert mesh.IsManifoldAndOriented(), mesh.GetName()
        names.append(mesh.GetName())
    warnings = [reader.GetWarning(i) for i in range(reader.GetWarningCount())]
    assert not warnings, warnings
    print(len(names))
