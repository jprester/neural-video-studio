import { createRealisticRenderer, type ReferenceOptions } from "./realistic";
import type { SkeletonFrame } from "../evaluation/types";
declare global {
  interface Window {
    reference?: {
      init(options: ReferenceOptions): Promise<unknown>;
      render(
        frame: number,
        mode: "native" | "procedural",
      ): { png: string; skeleton: SkeletonFrame };
    };
  }
}
let engine: Awaited<ReturnType<typeof createRealisticRenderer>>;
window.reference = {
  async init(options) {
    engine = await createRealisticRenderer(
      document.getElementById("capture") as HTMLCanvasElement,
      options,
    );
    return engine.info;
  },
  render(frame, mode) {
    const skeleton = engine.render(frame, mode);
    return {
      png: (document.getElementById("capture") as HTMLCanvasElement).toDataURL(
        "image/png",
      ),
      skeleton,
    };
  },
};
