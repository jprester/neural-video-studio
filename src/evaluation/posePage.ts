import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  poseIndices,
  connections,
  type Landmark,
  type SkeletonFrame,
} from "./types";
declare global {
  interface Window {
    poseTool?: {
      init(model: string, still?: boolean): Promise<void>;
      still(png: string): Promise<Landmark[][]>;
      detect(
        png: string,
        timestampMs: number,
        truth?: SkeletonFrame,
      ): Promise<{
        landmarks: Landmark[];
        worldLandmarks: Landmark[];
        overlay: string;
      }>;
    };
  }
}
let detector: PoseLandmarker;
window.poseTool = {
  async init(model, still = false) {
    detector?.close();
    const files = await FilesetResolver.forVisionTasks(
      "/node_modules/@mediapipe/tasks-vision/wasm",
    );
    detector = await PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: model, delegate: "CPU" },
      runningMode: still ? "IMAGE" : "VIDEO",
      numPoses: still ? 4 : 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: false,
    });
  },
  async still(png) {
    const img = new Image();
    img.src = png;
    await img.decode();
    return detector.detect(img).landmarks.map((pose) =>
      pose.map((p) => ({ ...p, visibility: p.visibility ?? 0, presence: p.presence ?? 0 })),
    );
  },
  async detect(png, timestampMs, truth) {
    const img = new Image();
    img.src = png;
    await img.decode();
    const canvas = document.getElementById("pose") as HTMLCanvasElement;
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const result = detector.detectForVideo(canvas, timestampMs);
    const landmarks = (result.landmarks[0] || []).map((p) => ({
      x: p.x,
      y: p.y,
      z: p.z,
      visibility: p.visibility ?? 0,
      presence: p.presence ?? 0,
    }));
    const worldLandmarks = (result.worldLandmarks[0] || []).map((p) => ({
      x: p.x,
      y: p.y,
      z: p.z,
      visibility: p.visibility ?? 0,
      presence: p.presence ?? 0,
    }));
    const draw = (points: Record<string, [number, number]>, color: string) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 3;
      for (const [a, b] of connections) {
        if (!points[a] || !points[b]) continue;
        ctx.beginPath();
        ctx.moveTo(points[a][0] * canvas.width, points[a][1] * canvas.height);
        ctx.lineTo(points[b][0] * canvas.width, points[b][1] * canvas.height);
        ctx.stroke();
      }
      for (const [x, y] of Object.values(points)) {
        ctx.beginPath();
        ctx.arc(x * canvas.width, y * canvas.height, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    if (truth)
      draw(
        Object.fromEntries(
          Object.entries(truth.joints).map(([name, p]) => [
            name,
            [p.image[0], p.image[1]],
          ]),
        ),
        "#32ddff",
      );
    draw(
      Object.fromEntries(
        Object.entries(poseIndices)
          .filter(
            ([, i]) =>
              landmarks[i] &&
              Math.min(landmarks[i]!.visibility, landmarks[i]!.presence) >= 0.5,
          )
          .map(([name, i]) => [name, [landmarks[i]!.x, landmarks[i]!.y]]),
      ),
      "#80ff43",
    );
    ctx.fillStyle = "#101b22";
    ctx.fillRect(0, 0, canvas.width, 30);
    ctx.fillStyle = "#fff";
    ctx.font = "16px sans-serif";
    ctx.fillText(
      `Local MediaPipe · green = confident detection · cyan = projected bones · ${(timestampMs / 1000).toFixed(3)}s`,
      10,
      21,
    );
    return {
      landmarks,
      worldLandmarks,
      overlay: canvas.toDataURL("image/png"),
    };
  },
};
