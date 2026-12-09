import * as THREE from 'three';
export function createStudio() {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#d9e3e5');
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.85 })); mesh.position.set(x, y, z); mesh.receiveShadow = true; scene.add(mesh); return mesh; };
  // 16 x 12 m room (back wall at z = -3), so wide lenses and big orbits stay
  // inside it (the original 10 m room with one side wall showed its edge).
  box(16, 0.12, 12, 0, -0.06, 3, '#c2b49b');
  box(16, 3.8, 0.15, 0, 1.9, -3, '#d7dfdc');
  box(0.15, 3.8, 12, -8, 1.9, 3, '#b7c8c9'); box(0.15, 3.8, 12, 8, 1.9, 3, '#b7c8c9');
  // Front wall (behind the camera in front views), for shots from behind.
  box(16, 3.8, 0.15, 0, 1.9, 9, '#cfd8d6');
  box(16, 0.1, 0.12, 0, 0.12, -2.89, '#80999b');
  for (let x = -6; x <= 6; x += 2) { box(1.45, 1.85, 0.05, x, 2.35, -2.90, '#526d77'); box(1.3, 1.7, 0.06, x, 2.35, -2.85, '#c6e7ed'); box(0.045, 1.7, 0.07, x, 2.35, -2.8, '#f1f0e5'); }
  for (let x = -8; x <= 8; x += 0.5) box(0.012, 0.002, 12, x, 0.002, 3, '#a99e87');
  scene.add(new THREE.HemisphereLight('#e7f6ff', '#827261', 2));
  const sun = new THREE.DirectionalLight('#fff0d6', 3.5); sun.position.set(-3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.left = -8; sun.shadow.camera.right = 8; sun.shadow.camera.top = 8; sun.shadow.camera.bottom = -8; sun.shadow.normalBias = 0.025; scene.add(sun);
  return scene;
}
