import type { PerspectiveCamera } from "three";
import { ease, shotAt } from "./timeline";
export function frameCamera(camera: PerspectiveCamera, t: number) {
  const approach = ease(t, 0, 3.7),
    turn = ease(t, 8.85, 9.9),
    entry = ease(t, 10, 12.95);
  // All lenses stay on the same side of the line between the actors.
  switch (shotAt(t)) {
    case 0:
      camera.position.set(0.03, 1.48, 2.55);
      camera.fov = 31;
      camera.lookAt(
        -0.58 + 0.52 * approach,
        1.13 + 0.03 * approach,
        -0.6 + 0.6 * approach,
      );
      break;
    case 1:
      camera.position.set(-0.56, 1.56, 2.03);
      camera.fov = 22;
      camera.lookAt(-0.02 - 0.113 * turn, 1.44, 0);
      break;
    case 2:
      camera.position.set(-0.7, 1.54, 1.94);
      camera.fov = 21;
      camera.lookAt(
        -1.36 + 0.32 * entry,
        1.46 - 0.04 * entry,
        -1.98 + 1.66 * entry,
      );
      break;
    case 3:
      camera.position.set(-0.64, 1.52, 2.47);
      camera.fov = 29;
      camera.lookAt(-0.62, 1.36, -0.12);
  }
  camera.updateProjectionMatrix();
}
