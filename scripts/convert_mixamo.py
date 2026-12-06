"""Optional local FBX -> textured GLB conversion using Blender; preserves inputs."""
import bpy, sys, json
from pathlib import Path
character, animation, output = [str(Path(p).resolve()) for p in sys.argv[sys.argv.index('--') + 1:]]
if Path(output).exists():
    raise RuntimeError('Refusing to overwrite derived GLB')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=character)
objects = set(bpy.data.objects)
target = next(o for o in objects if o.type == 'ARMATURE')
bpy.ops.import_scene.fbx(filepath=animation)
source_objects = set(bpy.data.objects) - objects
source = next(o for o in source_objects if o.type == 'ARMATURE')
action = source.animation_data.action.copy()
action.name = 'Native Jumping Jacks'
target.animation_data_create()
target.animation_data.action = action
if len(action.slots):
    target.animation_data.action_slot = action.slots[0]
for obj in source_objects:
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.context.scene.frame_start = int(action.frame_range[0])
bpy.context.scene.frame_end = int(action.frame_range[1])
bpy.context.scene.frame_set(bpy.context.scene.frame_start)
Path(output).parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_animation_mode='ACTIVE_ACTIONS', export_force_sampling=True)
print('NVS_GLB ' + json.dumps({'output': output, 'character': character, 'animation': animation, 'animation_frames': list(action.frame_range)}))
