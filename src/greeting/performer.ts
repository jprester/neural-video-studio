import {
  CatmullRomCurve3,
  Mesh,
  MeshStandardMaterial,
  TubeGeometry,
  Bone,
  Group,
  Quaternion,
  Vector3 as V,
} from "three";
import { loadRig, normalizedCharacter } from "../characters/skinned";
import { dressProxy } from "../characters/enhancedProxy";
import { blocking, ease, handle } from "./timeline";
const up = new V(0, 1, 0);
const pos = (b: Bone) => b.getWorldPosition(new V());
const rotation = (b: Bone) => b.getWorldQuaternion(new Quaternion());
function rotate(b: Bone, q: Quaternion) {
  const p = b.parent!.getWorldQuaternion(new Quaternion());
  b.quaternion.premultiply(p.clone().invert().multiply(q).multiply(p));
}
function aim(b: Bone, child: Bone, direction: V) {
  rotate(
    b,
    new Quaternion().setFromUnitVectors(
      pos(child).sub(pos(b)).normalize(),
      direction.normalize(),
    ),
  );
}
// Law of cosines with a pole vector to choose the elbow or knee side.
function reach(a: Bone, b: Bone, c: Bone, target: V, pole: V) {
  const start = pos(a),
    u = pos(b).distanceTo(start),
    v = pos(c).distanceTo(pos(b));
  const axis = target.clone().sub(start),
    d = Math.min(axis.length(), u + v - 0.00001);
  axis.normalize();
  const along = (u * u - v * v + d * d) / (2 * d);
  const offset = pole
    .addScaledVector(axis, -pole.dot(axis))
    .normalize()
    .multiplyScalar(Math.sqrt(Math.max(0, u * u - along * along)));
  aim(a, b, offset.addScaledVector(axis, along));
  aim(b, c, target.clone().sub(pos(b)));
}
export async function performer(url: string, maya: boolean, plain = false) {
  const rig = normalizedCharacter(await loadRig(url), maya ? 1.72 : 1.75);
  if (plain) {
    const material = new MeshStandardMaterial({
      color: maya ? "#e5a025" : "#c64438",
    });
    rig.root.traverse((o) => {
      if (o instanceof Mesh) o.material = material;
    });
  } else dressProxy(rig, maya ? "maya" : "scarlett");
  const group = new Group();
  group.add(rig.group);
  const b = rig.bones;
  const mouth = plain ? undefined : addSmile(group, maya);
  const fingers = rig.root
    .getObjectsByProperty("type", "Bone")
    .filter((o) => /RightHand(Index|Middle|Ring|Pinky)[123]$/.test(o.name));
  function pose(t: number, comb: Group) {
    group.visible = !maya || t >= 9.6;
    const { root, yaw, foot, swing, drop, turn } = blocking(t, maya);
    group.position.copy(root);
    group.position.y -= drop;
    group.rotation.y = yaw;
    rig.reset();
    const smile = maya
      ? ease(t, 10.7, 11.8)
      : ease(t, 5.25, 6.35) -
        0.76 * ease(t, 8.7, 9.3) +
        0.76 * ease(t, 10.9, 12.4);
    mouth?.scale.set(0.8 + 0.2 * smile, 0.47 + smile, 1);
    const dir = (x: number, y: number, z: number) =>
      new V(x, y, z).applyAxisAngle(up, yaw);
    const point = (x: number, y: number, z: number) => dir(x, y, z).add(root);
    const bend = maya ? 0 : 0.39 * (ease(t, 3, 3.8) - ease(t, 4.05, 4.98));
    b.spine!.rotateX(bend);
    const glance = maya
      ? 0.54 * ease(t, 10, 11) - 0.48 * turn
      : -0.61 * ease(t, 4.3, 5.7) - 1.04 * ease(t, 8.85, 9.52) + 1.18 * turn;
    rotate(b.head!, new Quaternion().setFromAxisAngle(up, glance));
    b.head!.rotateX(
      (maya ? 0 : 0.35 * (ease(t, 1.3, 3.4) - ease(t, 4.2, 5.5))) +
        0.035 * Math.sin(t * 4),
    );
    b.head!.rotateZ(
      0.1 * (ease(t, 5.8, 6.6) - ease(t, 8.4, 9.1)) + 0.045 * Math.sin(t * 2),
    );
    for (const side of [-1, 1]) {
      const left = side === 1;
      const ankle = (left ? b.leftAnkle : b.rightAnkle)!;
      const rest = rotation(ankle);
      reach(
        (left ? b.leftHip : b.rightHip)!,
        (left ? b.leftKnee : b.rightKnee)!,
        ankle,
        foot(side),
        dir(0, 0, 1),
      );
      rotate(ankle, rest.multiply(rotation(ankle).invert()));
      const shoulder = (left ? b.leftShoulder : b.rightShoulder)!;
      const elbow = (left ? b.leftElbow : b.rightElbow)!;
      const wrist = (left ? b.leftWrist : b.rightWrist)!;
      const finger = rig.root.getObjectByName(
        "mixamorig" + (left ? "Left" : "Right") + "HandMiddle1",
      ) as Bone;
      const beat = t - (maya ? 12.14 : 13.33);
      const wave =
        left !== maya ? ease(beat, 0, 0.64) - ease(beat, 2.1, 2.93) : 0;
      const flick = Math.sin(beat * 9);
      const goal = point(side * 0.235, 0.9 - drop, 0.05 - side * swing * 0.21);
      goal.lerp(point(side * (0.385 + 0.05 * flick), 1.5, 0.075), wave);
      const palm = dir(side * 0.04, -1, 0.27)
        .lerp(dir(side * (0.29 * flick + 0.15), 1, -0.12), wave)
        .normalize();
      let grip = 0;
      if (!left && !maya) {
        const lift = ease(t, 4, 5.23),
          brush = ease(t, 5.45, 6.44) - ease(t, 7.61, 8.63);
        const stroke = ease(t, 6.42, 7.62);
        grip = ease(t, 2.93, 3.91);
        const held = point(-0.06, 1.16, 0.33).lerp(
          point(-0.216, 1.476 - 0.19 * stroke, 0.046),
          brush,
        );
        const location = handle.clone().lerp(held, lift);
        const angle = 0.43 * lift + 1.14 * brush;
        comb.rotation.set(1.54 * lift, yaw * lift, 0, "YXZ");
        comb.rotateY(angle);
        palm
          .lerp(dir(0.56, -0.52, 0.68).lerp(dir(0.3, 0.42, 0.9), lift), grip)
          .normalize();
        goal.lerp(location.addScaledVector(palm, -0.09), grip);
      }
      reach(
        shoulder,
        elbow,
        wrist,
        goal,
        dir(side * (0.34 + wave), -0.42, -0.8 + wave * 0.85),
      );
      aim(wrist, finger, palm);
      if (grip) for (const joint of fingers) joint.rotateZ(0.78 * grip);
      if (grip === 1)
        comb.position.copy(pos(wrist)).addScaledVector(palm, 0.09);
      else if (!left && !maya) comb.position.copy(handle);
    }
  }
  return { group, pose };
}

function addSmile(group: Group, maya: boolean) {
  const lips = group.getObjectByName("lips")!;
  const mouth = new Mesh(
    new TubeGeometry(
      new CatmullRomCurve3([
        new V(-2.6, 0.6, -0.33),
        new V(0, -0.25, 0.25),
        new V(2.6, 0.6, -0.33),
      ]),
      14,
      0.36,
      8,
      false,
    ),
    new MeshStandardMaterial({ color: maya ? "#71332c" : "#983d39" }),
  );
  mouth.position.copy(lips.position);
  lips.parent!.add(mouth);
  lips.visible = false;
  return mouth;
}
