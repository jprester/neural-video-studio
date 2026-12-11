import { neutralWording } from "../../src/timeline/shotList";

type Model = {
  endpoint: string;
  family: "happywan" | "kling" | "flux";
  min: number;
  max: number;
  images: number;
  // Combined input + output price per started second for equal lengths.
  rates: Record<string, number>;
};
const models: Record<string, Model> = {
  happywan: {
    endpoint: "alibaba/happy-wan/edit-video",
    family: "happywan",
    min: 2,
    max: 45,
    images: 50,
    rates: { "480p": 0.1, "720p": 0.2, "1080p": 0.4 },
  },
  "happywan-prime": {
    endpoint: "alibaba/happy-wan/prime/edit-video",
    family: "happywan",
    min: 2,
    max: 45,
    images: 50,
    rates: { "480p": 0.1088, "720p": 0.224, "1080p": 0.448 },
  },
  "kling4-flash-edit": {
    endpoint: "kling/v4/flash/video-to-video",
    family: "kling",
    min: 3,
    max: 20,
    images: 10,
    rates: { "720p": 0.126 },
  },
  "kling4-edit": {
    endpoint: "kling/v4/video-to-video/edit",
    family: "kling",
    min: 3,
    max: 30,
    images: 10,
    rates: { "720p": 0.188, "1080p": 0.282 },
  },
  "flux31-edit": {
    endpoint: "blackforestlabs/flux-3.1/reference-to-video",
    family: "flux",
    min: 5,
    max: 20,
    images: 7,
    rates: { "720p": 0.13, "1080p": 0.23 },
  },
};

export function videoEdit(
  model = "happywan",
  via?: string,
  resolution = "720p",
) {
  const name = model === "alibaba/happywan" ? "happywan" : model;
  const provider = via ?? (name === "happywan" ? "openrouter" : "fal");
  if (provider !== "openrouter" && provider !== "fal")
    throw Error("Unknown provider " + provider);
  if (!Object.hasOwn(models, name)) throw Error("Unknown edit model " + model);
  if (provider === "openrouter" && name !== "happywan")
    throw Error(name + " requires fal");
  const spec = models[name];
  const endpoint = provider === "fal" ? spec.endpoint : "alibaba/happywan";
  const rate = spec.rates[resolution];
  if (!(rate > 0))
    throw Error("Unsupported resolution " + resolution + " for " + name);
  function validate(
    seconds: number,
    images: number,
    width: number,
    height: number,
    fps: number,
  ) {
    if (!(seconds >= spec.min && seconds <= spec.max) || images > spec.images)
      throw Error(
        name +
          " needs " +
          spec.min +
          "-" +
          spec.max +
          " seconds and at most " +
          spec.images +
          " images",
      );
    if (
      spec.family === "kling" &&
      (Math.min(width, height) < 700 ||
        Math.max(width, height) > 4553 ||
        fps > 60 ||
        width / height < 0.4 ||
        width / height > 2.5)
    )
      throw Error("Unsupported Kling source dimensions or fps");
  }
  return {
    name,
    provider,
    endpoint,
    resolution,
    rate,
    validate,
    inputFrames(frames: number, fps: number) {
      // Stay within the same billing increment. FLUX requires whole seconds.
      const ceiling = Math.ceil(frames / fps) * fps;
      return Math.max(
        spec.min * fps,
        spec.family === "flux" ? ceiling : Math.min(frames + 3, ceiling),
      );
    },
    estimate(seconds: number, price = rate) {
      return Math.round(Math.ceil(seconds) * price * 1e6) / 1e6;
    },
    prompt(text: string) {
      if (provider === "openrouter") return text;
      const clean = neutralWording(text);
      if (spec.family === "kling")
        return clean.replace(/\b(Video|Image) (\d+)/g, "@$1$2");
      if (spec.family === "flux")
        return clean.replace(/\b(Video|Image) (\d+)/g, (m) => m.toLowerCase());
      return clean;
    },
    falInput(prompt: string, video: string, images: string[], seconds: number) {
      if (provider !== "fal") throw Error("Expected fal adapter");
      switch (spec.family) {
        case "happywan":
          return {
            prompt,
            video_url: video,
            reference_image_urls: images,
            resolution,
            audio: false,
          };
        case "kling":
          return {
            prompt,
            video_url: video,
            image_urls: images,
            resolution,
            keep_audio: false,
          };
        case "flux":
          return {
            prompt,
            video_urls: [video],
            image_urls: images,
            resolution,
            duration: String(Math.ceil(seconds)),
          };
      }
    },
    cli(seed: number) {
      return provider === "fal"
        ? ["scripts/fal-edit.ts", "--model", name]
        : [
            "scripts/openrouter-edit.ts",
            "--model",
            endpoint,
            "--seed",
            String(seed),
          ];
    },
  };
}
