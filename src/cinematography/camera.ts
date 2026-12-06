import { PerspectiveCamera } from 'three';
export type CameraMode = 'wide-front' | 'gentle-orbit';
export function evaluateCamera(camera: PerspectiveCamera, time: number, mode: CameraMode) {
  const angle = mode === 'gentle-orbit' ? 0.13 * Math.sin(time * 0.35) : 0;
  camera.position.set(0.2 + 5.2 * Math.sin(angle), 2.15, 5.2 * Math.cos(angle));
  camera.lookAt(0.2, 0.95, 0); camera.updateMatrixWorld();
}
