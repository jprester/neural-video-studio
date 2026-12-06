# External asset provenance

All heavy source files, derived assets, detector weights and rendered media remain outside this repository. No existing source downloads were moved or modified.

| Asset | Source and use |
| --- | --- |
| `../../assets/models/mixamo/jeniffer.fbx` | User-supplied Mixamo character; selected as the textured, skinned fictional adult proxy. 5 skinned meshes and 5 mapped diffuse-material uses in the Three.js import. |
| `../../assets/models/mixamo/X-Bot.fbx` | User-supplied; preserved and not selected for these references. |
| `../../assets/animations/mixamo/Jumping Jacks.fbx` | User-supplied Mixamo skeletal animation; explicitly approved as native exercise substitute. Imported duration approximately 1.066667 seconds; looped at native speed for the five-second reference. |
| `../../assets/animations/mixamo/Female Dance Pose.fbx` | Inspected with Blender: two samples spanning 1/30 second, effectively static. Not presented as a dance animation. Other supplied exercise/pose downloads remain unchanged. |
| `../../assets/derived/mixamo/jeniffer-jumping-jacks.glb` | Derived locally with Blender from the supplied Jeniffer + Jumping Jacks FBX files. Used for GLB texture/skin/native-clip/procedural/reverse-seek smoke validation. The final reference pair uses the original FBX path. |
| `../../assets/models/mediapipe/pose_landmarker_full.task` | Downloaded from Google's versioned model URL below; inference runs locally. Each detector run records the model SHA-256. No paid image/video generation was used for this milestone. |

Adobe's [Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) permits using its characters and animations in films and other personal/commercial projects. Keep raw downloads external; this project records provenance and hashes rather than redistributing the character assets. No claim is made about motion-capture authorship beyond the user-supplied Mixamo download.

Detector source: `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`. The [official Pose Landmarker guide](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) documents the 33-landmark model, VIDEO mode and monotonic-timestamp inference. Runtime is the Yarn-locked `@mediapipe/tasks-vision` package. The model file is about 9.4 MB and is not committed.

Optional metadata inspection (Blender is not needed to run the FBX renderer):

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/inspect_fbx.py -- ../../assets/models/mixamo/jeniffer.fbx '../../assets/animations/mixamo/Jumping Jacks.fbx'
```

Optional derived GLB conversion, refusing to overwrite the destination:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/convert_mixamo.py -- ../../assets/models/mixamo/jeniffer.fbx '../../assets/animations/mixamo/Jumping Jacks.fbx' ../../assets/derived/mixamo/jeniffer-jumping-jacks.glb
yarn check:glb
```

The GLB smoke test renders native/procedural frames and verifies reverse-seek pixel identity, leaving previews in `/tmp/nvs-glb-native.png` and `/tmp/nvs-glb-procedural.png`. FBX and GLB material conversion can differ; this is format support validation, not a claim of pixel-equivalent exports. Three.js ignores an unsupported FBX shininess-exponent map and limits skin influences to four per vertex; Blender's GLB exporter similarly normalizes to four influences. Inspect each imported asset.

Canonical mapping is in `src/characters/boneMap.ts`. It accepts explicit source-name overrides and rejects missing or ambiguous required joints. Current native-clip rebinding is validated for compatible Mixamo bind axes/namespaces and clips embedded in the same GLB rig; it is not an automatic retargeter for every humanoid coordinate convention. World-space procedural IK uses measured limb lengths and does not depend on Mixamo names after mapping.
