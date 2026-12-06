import * as THREE from 'three';
import { knee, type Point, evaluateDance } from '../animation/stepTouch';
const up = new THREE.Vector3(0, 1, 0);
export function createHumanoid() {
  const group = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color: '#199d9c', roughness: 0.65 });
  const skin = new THREE.MeshStandardMaterial({ color: '#d9ac8a', roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: '#163d49', roughness: 0.7 });
  function sphere(radius: number, mat: THREE.Material) { const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 16), mat); m.castShadow = true; group.add(m); return m; }
  function bone(radius: number, mat: THREE.Material) { const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 16), mat); m.castShadow = true; group.add(m); return m; }
  function segment(m: THREE.Mesh, a: Point, b: Point) { const av = new THREE.Vector3(...a), bv = new THREE.Vector3(...b); m.position.copy(av).add(bv).multiplyScalar(0.5); m.scale.y = av.distanceTo(bv); m.quaternion.setFromUnitVectors(up, bv.sub(av).normalize()); }
  const torso = bone(0.205, suit), hips = sphere(0.19, dark), head = sphere(0.125, skin), neck = bone(0.055, skin);
  const legs = [0, 1].map(() => ({ upper: bone(0.075, dark), lower: bone(0.058, dark), knee: sphere(0.07, suit), shoe: new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.09, 0.28), dark) }));
  for (const leg of legs) { leg.shoe.castShadow = true; group.add(leg.shoe); }
  const arms = [0, 1].map(() => ({ upper: bone(0.049, suit), lower: bone(0.04, skin), hand: sphere(0.05, skin) }));
  function evaluate(time: number, bpm: number) {
    const pose = evaluateDance(time, bpm), p = pose.pelvis;
    hips.position.set(...p); hips.scale.set(1, 0.65, 0.7);
    segment(torso, [p[0], p[1] + 0.05, 0], [p[0], p[1] + 0.46, 0]);
    torso.scale.x = 1; torso.scale.z = 0.65;
    segment(neck, [p[0], p[1] + 0.46, 0], [p[0], p[1] + 0.55, 0]);
    head.position.set(p[0], p[1] + 0.67, 0); head.scale.set(0.88, 1.15, 0.95);
    legs.forEach((leg, i) => { const foot = i === 0 ? pose.left : pose.right; const hip: Point = [p[0] + (i === 0 ? -0.115 : 0.115), p[1], 0]; const ankle: Point = [foot[0], foot[1] + 0.09, 0]; const k = knee(hip, ankle); segment(leg.upper, hip, k); segment(leg.lower, k, ankle); leg.knee.position.set(...k); leg.shoe.position.set(foot[0], foot[1] + 0.045, 0.06); });
    arms.forEach((arm, i) => { const side = i === 0 ? -1 : 1; const shoulder: Point = [p[0] + side * 0.22, p[1] + 0.43, 0]; const elbow: Point = [p[0] + side * (0.32 + pose.armSwing * 0.16), p[1] + 0.18, 0.09]; const hand: Point = [p[0] + side * (0.4 + pose.armSwing * 0.2), p[1] + 0.05, 0.29]; segment(arm.upper, shoulder, elbow); segment(arm.lower, elbow, hand); arm.hand.position.set(...hand); });
  }
  return { group, evaluate };
}
