import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import * as T from "three";
import { room } from "./room";
import { performer } from "./performer";
import { fps, duration, shotAt } from "./timeline";
import { frameCamera } from "./camera";
declare const __ASSET_ROOT__: string;
declare global {
  interface Window {
    greeting?: (frame: number) => string;
  }
}
const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1280, 720, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(30, 16 / 9, 0.05, 30);
const comb = room(scene);
const url = "/@fs/" + __ASSET_ROOT__ + "/models/mixamo/X-Bot.fbx";
const params = new URLSearchParams(location.search);
const plain = params.has("plain");
const cast = [
  await performer(url, false, plain),
  await performer(url, true, plain),
];
scene.add(...cast.map((c) => c.group));
function draw(frame: number) {
  const t = frame / fps;
  cast.forEach((c) => c.pose(t, comb));
  frameCamera(camera, t);
  renderer.render(scene, camera);
}
const count = duration * fps;
function Player() {
  const [frame, setFrame] = useState(0),
    [running, play] = useState(false);
  useEffect(() => {
    draw(frame);
  }, [frame]);
  useEffect(() => {
    if (!running) return;
    const start = performance.now() - (frame * 1000) / fps;
    let id: number;
    function tick(now: number) {
      setFrame(Math.floor((now - start) * fps) % count);
      id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running]);
  return (
    <>
      <strong>Scarlett &amp; Maya</strong>　 /　{" "}
      {["The comb", "The glance", "At the door", "Hello"][shotAt(frame / fps)]}
      <div
        ref={(el) => {
          el?.appendChild(renderer.domElement);
        }}
      />
      <input
        aria-label="Frame"
        type="range"
        min="0"
        max={count - 1}
        value={frame}
        onChange={(e) => {
          play(false);
          setFrame(+e.target.value);
        }}
      />
      <button onClick={() => play(!running)}>
        {running ? "Pause" : "Play"}
      </button>
      <button onClick={() => setFrame(0)} disabled={running}>
        Reset
      </button>
      {(frame / fps).toFixed(2)} s　 /　 {duration} s
    </>
  );
}
if (params.has("capture"))
  window.greeting = (frame) => {
    draw(frame);
    return renderer.domElement.toDataURL("image/jpeg", 0.95);
  };
else createRoot(document.getElementById("root")!).render(<Player />);
