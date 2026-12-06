"""Read user-supplied FBX metadata with Blender; never saves or changes inputs."""
import bpy, json, sys
from pathlib import Path
paths = sys.argv[sys.argv.index('--') + 1:]
for filename in paths:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(Path(filename).resolve()))
    rigs = [o for o in bpy.data.objects if o.type == 'ARMATURE']
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    actions = []
    for action in bpy.data.actions:
        actions.append({'name': action.name, 'frames': list(action.frame_range), 'duration': (action.frame_range[1] - action.frame_range[0]) / bpy.context.scene.render.fps})
    print('NVS_ASSET ' + json.dumps({'file': filename, 'fps': bpy.context.scene.render.fps, 'rigs': [{'name': r.name, 'bones': [b.name for b in r.data.bones]} for r in rigs], 'meshes': [{'name': m.name, 'vertices': len(m.data.vertices), 'materials': [x.name for x in m.data.materials]} for m in meshes], 'images': [{'name': i.name, 'packed': bool(i.packed_file), 'size': list(i.size)} for i in bpy.data.images], 'actions': actions}))
