import * as THREE from 'three';
import { createStudio } from '../scenes/studio';
import { createHumanoid } from '../characters/humanoid';
import { evaluateCamera, type CameraMode } from '../cinematography/camera';
import { frameTime } from '../timeline/time';
export function createRenderer(canvas: HTMLCanvasElement, width: number, height: number) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false); renderer.setPixelRatio(1); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = createStudio(), actor = createHumanoid(); scene.add(actor.group);
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
  function render(frame: number, fps: number, bpm: number, mode: CameraMode) { const t = frameTime(frame, fps); actor.evaluate(t, bpm); evaluateCamera(camera, t, mode); renderer.render(scene, camera); }
  return { render, dispose() { scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const materials = Array.isArray(o.material) ? o.material : [o.material]; materials.forEach(m => m.dispose()); } }); renderer.dispose(); } };
}
