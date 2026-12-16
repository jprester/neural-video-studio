import * as T from "three";
import { handle } from "./timeline";
export function room(scene: T.Scene) {
  function box(
    parent: T.Object3D,
    color: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
  ) {
    const m = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color }),
    );
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const cream = "#f3dfc5",
    trim = "#fff1db";
  scene.background = new T.Color("#938173");
  for (let i = 0; i < 42; i++)
    box(
      scene,
      ["#986448", "#a56d49", "#b07852", "#996646"][i % 4],
      8,
      0.05,
      0.198,
      0,
      -0.025,
      -5 + i * 0.2,
    );
  for (const [x, w] of [
    [-2.99, 2.02],
    [1.51, 4.98],
  ]) {
    box(scene, cream, w, 3.4, 0.13, x, 1.7, -1.85);
    box(scene, trim, w, 0.14, 0.17, x, 0.07, -1.85);
  }
  box(scene, cream, 1, 1.2, 0.13, -1.48, 2.8, -1.85);
  box(scene, "#937257", 8, 3, 0.1, 0, 1.5, -4.8);
  box(scene, "#c7a582", 0.1, 3, 3, -0.88, 1.5, -3.39);
  for (const x of [-2.025, -0.935])
    box(scene, trim, 0.09, 2.29, 0.21, x, 1.145, -1.85);
  box(scene, trim, 1.18, 0.09, 0.21, -1.48, 2.245, -1.85);
  const door = new T.Group();
  scene.add(door);
  door.position.set(-1.98, 0, -1.76);
  door.rotation.y = -1.24;
  box(door, trim, 1, 2.19, 0.05, 0.5, 1.1, 0);
  for (const y of [0.5, 1.59])
    for (const x of [0.28, 0.72]) box(door, cream, 0.35, 0.85, 0.07, x, y, 0);
  box(door, "#96632e", 0.12, 0.05, 0.15, 0.86, 1.03, 0);
  box(scene, "#b67a46", 1.45, 0.065, 1.36, 0.74, 0.895, 0.91);
  for (const x of [0.1, 1.38])
    for (const z of [0.32, 1.49])
      box(scene, "#8a522e", 0.08, 0.87, 0.08, x, 0.435, z);
  const comb = new T.Group();
  scene.add(comb);
  comb.position.copy(handle);
  const teal = "#006666";
  box(comb, teal, 0.24, 0.018, 0.023, 0.068, 0, 0);
  for (let i = 0; i < 18; i++)
    box(comb, teal, 0.004, 0.012, 0.06, 0.06 + i * 0.007, 0, 0.03);
  scene.add(new T.HemisphereLight("#fff8eb", "#f6c6a9", 1.65));
  const sun = new T.DirectionalLight("#fff1d8", 2.45);
  sun.position.set(4, 4, 3);
  sun.target.position.set(-0.6, 0.9, -0.6);
  scene.add(sun, sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -3,
    right: 3,
    bottom: -3,
    top: 3,
    near: 0.1,
    far: 14,
  });
  sun.shadow.normalBias = 0.007;
  // Off-camera window mullions cast a diagonal grid on the plaster.
  for (let i = 0; i < 6; i++)
    box(scene, cream, 0.04, 5, 0.05, 2, 0.8, -2 + i * 0.74);
  for (let i = 0; i < 4; i++)
    box(scene, cream, 0.045, 0.045, 6, 2, 1.25 + i * 0.83, 0);
  return comb;
}
