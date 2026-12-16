import * as THREE from "three";
import type { Character } from "./skinned";

const palettes = {
  maya: { skin: "#bc805b", hair: "#30201a", suit: "#20202b", shoe: "#fff8ef" },
  emma: { skin: "#e5aa88", hair: "#c79652", suit: "#cb1738", shoe: "#fff8ef" },
  isabella: { skin: "#ba7955", hair: "#24171b", suit: "#171824", shoe: "#222535" },
  scarlett: { skin: "#edb899", hair: "#8c3928", suit: "#171921", shoe: "#f7f3ed" },
};
type Role = keyof typeof palettes;

// X-Bot's unscaled T-pose is in centimetres, facing +Z. Paint in bind
// space so stripes and hems deform with the mesh, including at the joints.
function costume(role: Role) {
  const { skin, suit, shoe } = palettes[role];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext("2d")!;
  c.setTransform(5, 0, 0, -5, 512, 1024);
  c.fillStyle = skin;
  c.fillRect(-102, 0, 204, 204);
  const gold = "#ffb813";
  c.fillStyle = suit;
  c.beginPath();
  c.moveTo(-14, 135);
  c.lineTo(-12, 150);
  c.lineTo(-8, 151);
  c.quadraticCurveTo(0, 126, 8, 151);
  c.lineTo(12, 150);
  c.lineTo(14, 135);
  if (role === "isabella" || role === "maya") {
    c.lineTo(14, 124);
    c.lineTo(-14, 124);
  } else {
    c.lineTo(20, 91);
    c.quadraticCurveTo(0, 85, -20, 91);
  }
  c.closePath();
  c.fill();
  if (role === "scarlett") {
    c.save();
    c.clip();
    c.fillStyle = "#fffcf4";
    for (let x = -17; x <= 16; x += 6) c.fillRect(x, 80, 3, 74);
    c.restore();
    c.fillStyle = "#f8f2e7";
    c.fillRect(-24, 0, 48, 77);
  }
  if (role === "isabella") {
    c.fillStyle = gold;
    c.fillRect(-24, 88, 48, 20);
    c.fillRect(-24, 10, 48, 52);
    c.fillStyle = suit;
    for (const x of [-9, 9]) {
      c.beginPath();
      c.arc(x, 53, 5, 0, 2 * Math.PI);
      c.fill();
      c.fillStyle = gold;
      c.beginPath();
      c.arc(x, 53, 3.2, 0, 2 * Math.PI);
      c.fill();
      c.fillStyle = suit;
    }
  }
  if (role === "maya") {
    c.fillStyle = "#e69918";
    c.fillRect(-24, 81, 48, 28);
    c.fillRect(-24, 9, 48, 30);
  }
  c.fillStyle = shoe;
  c.fillRect(-24, 0, 48, 11);
  c.fillStyle = role === "isabella" ? "#444653" : "#c2b9b1";
  c.fillRect(-24, 0, 48, 2.4);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
}

function headDetails(role: Role) {
  const group = new THREE.Group();
  const { skin, hair } = palettes[role];
  const sphere = new THREE.SphereGeometry(1, 24, 16);
  function shape(color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    const mesh = new THREE.Mesh(sphere, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.rotation.z = tilt;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  }
  // Soften the angular visor and indicate the facial planes at layout scale.
  shape(skin, 0, 166.1, 5.7, 8.15, 10.1, 7.45);
  shape(skin, 0, 166.7, 12.9, 1.05, 2.4, 1.65);
  shape("#934c49", 0, 163.6, 12.86, 2.15, 0.47, 0.38).name = "lips";
  for (const side of [-1, 1]) {
    shape("#49302a", side * 3.1, 168.2, 12.33, 1.38, 0.53, 0.55);
    shape("#56342a", side * 3.1, 170.1, 12, 1.92, 0.37, 0.65, -side * 0.12);
    shape(skin, side * 8.3, 166.3, 1, 1.1, 2.35, 1.4);
    shape(hair, side * 5, 175.5, 4.7, 5, 6.3, 7, side * 0.52);
    shape(hair, side * 8.1, 169, 1, 2.6, 8.4, 7.5, side * 0.07);
  }
  shape(hair, 0, 172, -4.4, 10.1, 11.6, 10.1);
  if (role === "maya") {
    for (const side of [-1, 1]) {
      shape(hair, side * 7.7, 155, -7, 5.7, 17, 7, side * .14);
      for (let i = 0; i < 13; i++) {
        const a = i * 0.21;
        shape(i % 3 ? hair : "#513025", side * (9 + Math.sin(i*4)) * Math.sin(a),
          165 + 14 * Math.cos(a), -4 + 3 * Math.cos(i*3), 5, 6, 6);
      }
    }
  } else if (role === "emma") {
    shape(hair, 0, 181, -11, 6, 5.8, 6.2);
    shape("#fff4d8", 0, 173.6, 0, 10.56, 1.24, 12.8);
  } else {
    for (const side of [-1, 1])
      shape(hair, side * 7.7, 161, -7, 5.1, role === "scarlett" ? 11 : 14, 7, side * 0.22);
  }
  return group;
}

/** Called after camera fitting. Reset to bind pose before converting from
 * mesh space to bone space. The next absolute frame restores the animation. */
export function dressProxy(character: Character, role: string) {
  const surface = character.root.getObjectByName("Beta_Surface");
  const joints = character.root.getObjectByName("Beta_Joints");
  if (!(surface instanceof THREE.SkinnedMesh && joints instanceof THREE.SkinnedMesh))
    throw new Error("Enhanced previs requires Mixamo X-Bot");
  if (role !== "maya" && role !== "emma" && role !== "isabella" && role !== "scarlett")
    throw new Error(`Unknown enhanced performer: ${role}`);
  character.reset();
  const material = costume(role);
  // Cover the narrow ball joint between the pelvis and ribs. Paint this
  // insert in the same coordinates as the surrounding suit.
  const waist = new THREE.Mesh(
    new THREE.CylinderGeometry(11, 12, 19, 32).scale(1, 1, 0.87).translate(0, 115.5, 0.35),
    material,
  );
  waist.castShadow = true;
  for (const mesh of [surface, joints, waist]) {
    const pos = mesh.geometry.getAttribute("position");
    const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    for (let i = 0; i < pos.count; i++) {
      // Recess the front of the visor under the new facial surface.
      if (mesh === surface && pos.getY(i) > 156 && pos.getZ(i) > 0)
        pos.setZ(i, pos.getZ(i) * 0.74);
      uv.setXY(i, 0.5 + pos.getX(i) * 5 / 1024, pos.getY(i) * 5 / 1024);
    }

    mesh.geometry.setAttribute("uv", uv);
    mesh.material = material;
  }
  const spine = character.bones.spine!;
  waist.applyMatrix4(spine.matrixWorld.clone().invert().multiply(surface.matrixWorld));
  spine.add(waist);
  if (role === "maya") {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(13, 24, 21, 40, 1, true).scale(1,1,0.82).translate(0,95,0),
      new THREE.MeshStandardMaterial({ color: "#e69918", side: THREE.DoubleSide }),
    );
    const hips = character.bones.hips!;
    skirt.applyMatrix4(hips.matrixWorld.clone().invert().multiply(surface.matrixWorld));
    hips.add(skirt);
  }
  const head = character.bones.head!;
  const details = headDetails(role);
  details.applyMatrix4(head.matrixWorld.clone().invert().multiply(surface.matrixWorld));
  head.add(details);
}
