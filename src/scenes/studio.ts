import * as THREE from 'three';
export function createStudio() {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#d9e3e5');
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.85 })); mesh.position.set(x, y, z); mesh.receiveShadow = true; scene.add(mesh); return mesh; };
  box(10, 0.12, 9, 0, -0.06, 0, '#c2b49b');
  box(10, 3.8, 0.15, 0, 1.9, -3, '#d7dfdc'); box(0.15, 3.8, 7, -5, 1.9, 0.5, '#b7c8c9');
  box(10, 0.1, 0.12, 0, 0.12, -2.89, '#80999b');
  for (let x = -4; x <= 4; x += 2) { box(1.45, 1.85, 0.05, x, 2.35, -2.90, '#526d77'); box(1.3, 1.7, 0.06, x, 2.35, -2.85, '#c6e7ed'); box(0.045, 1.7, 0.07, x, 2.35, -2.8, '#f1f0e5'); }
  for (let x = -5; x <= 5; x += 0.5) box(0.012, 0.002, 9, x, 0.002, 0, '#a99e87');
  scene.add(new THREE.HemisphereLight('#e7f6ff', '#827261', 2));
  const sun = new THREE.DirectionalLight('#fff0d6', 3.5); sun.position.set(-3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.left = -5; sun.shadow.camera.right = 5; sun.shadow.camera.top = 5; sun.shadow.camera.bottom = -5; sun.shadow.normalBias = 0.025; scene.add(sun);
  return scene;
}
