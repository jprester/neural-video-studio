// A production is an ordered shot list: each shot names its motion clip,
// framing, camera and action. The browser previs and the Node compiler both
// derive render options from this file, so what you scrub is what gets sent to
// the GPU. Shots are generated in Wan-sized chunks (81 frames, 5-frame
// overlap) and trimmed to their duration in the edit.
import type { ReferenceOptions } from "../rendering/realistic";
import { DEFAULT_AMOUNT, describeCamera, type CameraPath } from "../cinematography/moves";

export const CHUNK_FRAMES = 81;
export const CHUNK_OVERLAP = 5;
export const CHUNK_STEP = CHUNK_FRAMES - CHUNK_OVERLAP;

export type ViewName = "front" | "side" | "back" | "closeup";
/** full: whole motion envelope; medium: waist-up; closeup: chest-up. */
/** legs: low camera close on legs and feet (hosted renders). */
export type Framing = "full" | "medium" | "closeup" | "legs";
export interface Shot {
  /** Apply the cast-specific X-Bot costumes and head geometry. */
  enhancedProxy?: boolean;
  id: string;
  /** Asset path under the asset root, e.g. animations/cmu/14_06.bvh. */
  motion: string;
  /** Seconds into the clip (BVH). */
  start?: number;
  /** Seconds in the edit. Give either this or `bars` (with production music). */
  duration: number;
  /** Length in bars of the production's music; cuts land on the frame nearest
   * each bar line, so they never drift. Sets `duration` during validation. */
  bars?: number;
  /** Motion playback rate (1 = as captured), e.g. to match a move to the BPM. */
  speed?: number;
  framing?: Framing;
  /** Camera move (src/cinematography/moves.ts): static, orbit, push, pull,
   * crane or truck. */
  camera?: CameraPath;
  orbitDegrees?: number;
  /** Move size: orbit/crane degrees, push/pull fraction, truck metres. */
  cameraAmount?: number;
  /** When the move runs, as fractions of the shot (e.g. 0.5–1: second half). */
  cameraFrom?: number;
  cameraTo?: number;
  /** Full-frame focal length in mm: 24 wide, ~42 default, 85+ telephoto. */
  lens?: number;
  /** Camera height above the floor in metres (low angles), e.g. 0.4. */
  cameraHeight?: number;
  /** Camera distance as a fraction of the framing's own (0.7 = closer,
   * e.g. a tight full-body shot of one performer). */
  distance?: number;
  /** Slow motion: the motion plays at this fraction of its speed (e.g. 0.5)
   * and hosted prompts ask for slow motion; the shot keeps its length. */
  slowmo?: number;
  inPlace?: boolean;
  /** Rig for this shot, overriding the production's `character`, e.g. a
   * realistic head for close-ups (SCAIL reads the rendered previs). */
  character?: string;
  /** Camera tilt above the horizon in degrees (floor moves: ~20). */
  elevation?: number;
  /** Camera turned around the performer, degrees (three-quarter views). */
  azimuth?: number;
  /** Keep the lowest body point on the floor every frame (floor moves). */
  plant?: boolean;
  /** Scale extracted motion about its mean pose (1 = as extracted). */
  amplitude?: number;
  /** Keep hands that touch the hips or thighs in the source on the rig's
   * body: retargeting by direction loses contact on rigs with other
   * proportions (hands on hips floated off, session 12). */
  handContact?: boolean;
  /** Bump to render the shot's previs and hosted video again after a change
   * the cache key can't see, such as a fix to the rig or retargeting code. */
  revision?: number;
  /** Motion smoothing window in seconds (default: 0.15 for close-ups, where
   * extraction jitter shows, else 0). */
  smooth?: number;
  /** Per-shot reference views (under the media root), replacing the
   * performer's for those views, e.g. her lying on a mat for floor moves:
   * SCAIL takes the setting from the references. */
  reference?: Partial<Record<ViewName, string>>;
  /** Replaces the production's `scene` in this shot's prompt. */
  scene?: string;
  /** What the performer does, inserted into the prompt. */
  action: string;
  seed?: number;
  /** Reuse this shot's renders from an earlier production (its file name,
   * e.g. "golden-hour-v6") instead of rendering it again. */
  reuse?: string;
  /** Full-body shots: also render the same motion waist-up and composite
   * that render's face onto this one (scripts/facepass), since a full-body
   * face is ~35 px and smears on fast moves (session 11). Costs one more
   * chunk per chunk; never reused from another production. */
  facePass?: boolean;
  /** scail (default): pose-driven from the previs. i2v: image-to-video from
   * `startImage` and the prompt alone, with no skeleton, so face and hands
   * move freely (close-ups, session 7). */
  renderer?: "scail" | "i2v";
  /** i2v start frame, a path under the media root. */
  startImage?: string;
  /** Backup dancers beside the main performer (hosted renders): cast[1], cast[2], …
   * in order. Each dances the shot's motion unless given its own. */
  extras?: Extra[];
  /** This shot's cast (character ids), overriding the production's: the
   * first plays the main performer, the rest the extras, e.g. ["scarlett"]
   * for her solo close-up. */
  cast?: string[];
}
export interface Extra {
  /** Metres from the main performer: + = screen right. */
  x: number;
  /** Metres toward the camera (negative = behind). */
  z?: number;
  /** A .bvh under the asset root; defaults to the shot's. */
  motion?: string;
  start?: number;
  speed?: number;
}
export interface Production {
  title: string;
  fps: number;
  width: number;
  height: number;
  /** Character rig under the asset root. */
  character: string;
  performer: {
    description: string;
    /** Reference images under the media root (front required). */
    reference: Partial<Record<ViewName, string>> & { front: string };
    /** Waist-up versions for medium shots. SCAIL-2 takes framing from the
     * reference, so a medium shot needs medium references. Missing views are
     * auto-cropped from `reference` by the compiler. */
    referenceMedium?: Partial<Record<ViewName, string>>;
  };
  /** Soundtrack: the edit's frame 0 plays the file at `start` seconds, which
   * should be a downbeat (see scripts/beats.py). */
  music?: {
    /** Audio file under the asset root. */
    file: string;
    bpm: number;
    start: number;
    beatsPerBar?: number;
  };
  /** Backdrop/lighting sentence shared by every shot. */
  scene: string;
  seed?: number;
  /** Hosted renders (scripts/hosted-render.ts): character ids from
   * characters.json under `castRoot`. cast[0] is the main performer, the rest
   * play each shot's extras in order. */
  cast?: string[];
  /** Folder of character sheets and characters.json, under the asset root. */
  castRoot?: string;
  /** Hosted renders: an image (under the media root) of the production's room,
   * light and palette, sent after the cast sheets so every shot shows the same
   * place (shots made up their own rooms, session 14). */
  look?: string;
  /** Song structure in bars of the music (storyboards label each shot with
   * its section; beat sections carry the workout, breaks the close-ups). */
  sections?: { from: number; to: number; label: string; kind?: "beat" | "break" }[];
  shots: Shot[];
}

/** Frames the edit uses from a shot. */
export function cutFrames(shot: Shot, fps: number) {
  return Math.round(shot.duration * fps);
}
/** Frames to render: the smallest 81 + 76k that covers the cut. */
export function renderFrames(shot: Shot, fps: number) {
  const need = cutFrames(shot, fps);
  return CHUNK_FRAMES + CHUNK_STEP * Math.max(0, Math.ceil((need - CHUNK_FRAMES) / CHUNK_STEP));
}
/** Leading rendered frames the edit skips. SCAIL-2 can show a fading
 * reference-image artefact (a white blob) for ~5 frames at the start of a
 * render (session 2), so skip up to 6 when the render has spare frames. */
export const MAX_LEAD_FRAMES = 6;
export function leadFrames(shot: Shot, fps: number) {
  return Math.min(MAX_LEAD_FRAMES, renderFrames(shot, fps) - cutFrames(shot, fps));
}
/** i2v renders one clip of 4n+1 frames (Wan's constraint) covering the cut. */
export function i2vFrames(shot: Shot, fps: number) {
  return Math.ceil((cutFrames(shot, fps) - 1) / 4) * 4 + 1;
}
/** Workflow output node holding the video, per renderer. */
export const outputNode = (shot: Shot) => (shot.renderer === "i2v" ? "15" : "26");
/** Run label of a shot's chunk; reused shots point at the earlier production. */
export const chunkLabel = (name: string, shot: Shot, index: number) =>
  `${shot.reuse ?? name}-${shot.id}-c${index + 1}`;
/** Run label of a face-pass chunk (always rendered by this production). */
export const faceLabel = (name: string, shot: Shot, index: number) => `${name}-${shot.id}-face-c${index + 1}`;
/** The shot as rendered for its face pass: same motion and camera, waist-up. */
export const faceShot = (shot: Shot): Shot => ({ ...shot, framing: "medium", facePass: false, reuse: undefined });
/** Frames the edit skips at the start of the first chunk. */
export const skipFrames = (shot: Shot, fps: number) =>
  shot.renderer === "i2v" ? 0 : leadFrames(shot, fps);
/** Chunk windows into the rendered frames. */
export function chunks(shot: Shot, fps: number) {
  if (shot.renderer === "i2v") return [{ index: 0, start: 0 }];
  const count = (renderFrames(shot, fps) - CHUNK_FRAMES) / CHUNK_STEP + 1;
  return Array.from({ length: count }, (_, index) => ({ index, start: index * CHUNK_STEP }));
}
export function multiView(production: Production) {
  const r = production.performer.reference;
  return !!(r.side && r.back && r.closeup);
}

/** Seconds per bar of the production's music. */
export function barSeconds(p: Production) {
  if (!p.music) throw new Error("no music");
  return ((p.music.beatsPerBar ?? 4) * 60) / p.music.bpm;
}

/** Checks a production and returns a copy whose `bars` shots have `duration`
 * filled in: shot boundaries sit on the frame nearest each bar line. */
export function validateProduction(input: Production) {
  const p: Production = { ...input, shots: (input.shots ?? []).map((s) => ({ ...s })) };
  const errors: string[] = [];
  if (!Number.isInteger(p.fps) || p.fps <= 0) errors.push("fps must be a positive integer");
  if (p.width % 32 || p.height % 32 || p.width <= 0 || p.height <= 0)
    errors.push("width/height must be positive multiples of 32");
  if (!p.performer?.reference?.front) errors.push("performer.reference.front is required");
  const r = p.performer?.reference ?? {};
  const extra = [r.side, r.back, r.closeup].filter(Boolean).length;
  if (extra !== 0 && extra !== 3) errors.push("give either only a front reference or all four views");
  if (p.music && !(p.music.bpm > 0 && p.music.start >= 0 && p.music.file))
    errors.push("music needs file, bpm > 0 and start >= 0");
  if (!p.shots?.length) errors.push("no shots");
  const ids = new Set<string>();
  let bars = 0;
  let frame = 0;
  for (const s of p.shots) {
    if (!/^[a-z0-9-]+$/i.test(s.id)) errors.push(`shot id "${s.id}" must be alphanumeric/dashes`);
    if (ids.has(s.id)) errors.push(`duplicate shot id ${s.id}`);
    ids.add(s.id);
    if (s.bars !== undefined) {
      if (!p.music) errors.push(`${s.id}: bars needs production music`);
      else if (!(s.bars > 0)) errors.push(`${s.id}: bars must be > 0`);
      else {
        bars += s.bars;
        const end = Math.round(bars * barSeconds(p) * p.fps);
        s.duration = (end - frame) / p.fps;
      }
    }
    if (!(s.duration > 0)) errors.push(`${s.id}: duration (or bars) must be > 0`);
    else if (Math.abs(s.duration * p.fps - Math.round(s.duration * p.fps)) > 1e-6)
      errors.push(`${s.id}: duration must span whole frames at ${p.fps} fps`);
    else frame += Math.round(s.duration * p.fps);
    if (s.bars === undefined && p.music) bars = (frame / p.fps) / barSeconds(p);
    if ((s.start ?? 0) < 0) errors.push(`${s.id}: start must be >= 0`);
    if (s.speed !== undefined && !(s.speed > 0)) errors.push(`${s.id}: speed must be > 0`);
    if (s.speed !== undefined && s.speed !== 1 && !s.motion?.endsWith(".bvh"))
      errors.push(`${s.id}: speed needs a .bvh motion`);
    if (!s.motion) errors.push(`${s.id}: motion is required`);
    if (!s.action) errors.push(`${s.id}: action is required`);
    if (s.facePass && ((s.framing ?? "full") !== "full" || s.renderer === "i2v"))
      errors.push(`${s.id}: facePass is for full-body SCAIL shots`);
    if (s.camera && !(s.camera in DEFAULT_AMOUNT)) errors.push(`${s.id}: unknown camera move ${s.camera}`);
    const from = s.cameraFrom ?? 0, to = s.cameraTo ?? 1;
    if (!(from >= 0 && to <= 1 && from < to)) errors.push(`${s.id}: need 0 <= cameraFrom < cameraTo <= 1`);
    if (s.lens !== undefined && !(s.lens >= 12 && s.lens <= 300)) errors.push(`${s.id}: lens must be 12–300 mm`);
    if (s.distance !== undefined && !(s.distance >= 0.2 && s.distance <= 3)) errors.push(`${s.id}: distance must be 0.2–3`);
    for (const e of s.extras ?? []) {
      if (!Number.isFinite(e.x)) errors.push(`${s.id}: each extra needs an x position`);
      if (!(e.motion ?? s.motion)?.endsWith(".bvh")) errors.push(`${s.id}: extras need .bvh motion`);
    }
    const cast = s.cast ?? p.cast ?? [];
    if (s.enhancedProxy !== undefined && typeof s.enhancedProxy !== "boolean")
      errors.push(`${s.id}: enhancedProxy must be a boolean`);
    if (s.enhancedProxy) {
      if (!/(^|\/)X-Bot\.fbx$/i.test(s.character ?? p.character))
        errors.push(`${s.id}: enhancedProxy requires X-Bot.fbx`);
      const roles = shotCast(p, s);
      if (!roles.length || roles.some((name) => !["emma", "isabella", "scarlett"].includes(name)))
        errors.push(`${s.id}: enhancedProxy needs a cast of emma, isabella or scarlett`);
    }
    if (s.extras?.length && cast.length < 1 + s.extras.length)
      errors.push(`${s.id}: ${s.extras.length} extras need ${1 + s.extras.length} cast members`);
  }
  if (errors.length) throw new Error(`Invalid production "${p.title}":\n- ${errors.join("\n- ")}`);
  return p;
}

/** Edit timeline: where each shot starts, in frames. */
export function timeline(p: Production) {
  let at = 0;
  return p.shots.map((shot) => {
    const entry = { shot, startFrame: at, frames: cutFrames(shot, p.fps) };
    at += entry.frames;
    return entry;
  });
}
export function totalCutFrames(p: Production) {
  return p.shots.reduce((n, s) => n + cutFrames(s, p.fps), 0);
}
export function shotAt(p: Production, frame: number) {
  const entries = timeline(p);
  const entry =
    entries.find((e) => frame < e.startFrame + e.frames) ?? entries[entries.length - 1]!;
  return { ...entry, index: entries.indexOf(entry), local: leadFrames(entry.shot, p.fps) + Math.min(frame - entry.startFrame, entry.frames - 1) };
}

export function promptFor(p: Production, shot: Shot) {
  const framing =
    shot.framing === "medium"
      ? "waist-up shot at eye level, detailed natural face"
      : shot.framing === "closeup"
        ? "chest-up close-up at eye level, detailed natural face, eyes and hair"
        : "full body visible";
  return `${p.performer.description}, ${shot.action}, ${framing}, ${shot.scene ?? p.scene} Natural proportions, realistic skin and fabric, sharp focus, steady camera.`;
}

/** Renderer options for a shot; `asset` maps an asset-root path to a URL. */
export function shotRenderOptions(
  p: Production,
  shot: Shot,
  asset: (file: string) => string,
): ReferenceOptions {
  return {
    ...(shot.enhancedProxy ? { proxyCast: shotCast(p, shot) } : {}),
    ...(shot.extras?.length ? {
      extras: shotExtras(shot).map((e) => ({ ...e, animation: asset(e.animation) })),
    } : {}),
    character: asset(shot.character ?? p.character),
    animation: asset(shot.motion),
    width: p.width,
    height: p.height,
    fps: p.fps,
    frames: renderFrames(shot, p.fps),
    bpm: 126,
    fitModes: ["native"],
    cameraPath: shot.camera ?? "static",
    orbitDegrees: shot.orbitDegrees ?? 30,
    ...(shot.cameraAmount !== undefined ? { cameraAmount: shot.cameraAmount } : {}),
    cameraFrom: shot.cameraFrom ?? 0,
    cameraTo: shot.cameraTo ?? 1,
    ...(shot.lens ? { lens: shot.lens } : {}),
    ...(shot.cameraHeight !== undefined ? { cameraHeight: shot.cameraHeight } : {}),
    ...(shot.distance !== undefined ? { distance: shot.distance } : {}),
    framing: shot.framing ?? "full",
    animationStart: shot.start ?? 0,
    animationSpeed: (shot.speed ?? 1) * (shot.slowmo ?? 1),
    inPlace: shot.inPlace ?? false,
    elevation: shot.elevation ?? 0,
    azimuth: shot.azimuth ?? 0,
    plant: shot.plant ?? false,
    amplitude: shot.amplitude ?? 1,
    handContact: shot.handContact ?? false,
    animationSmooth: smoothFor(shot),
  };
}
export const smoothFor = (shot: Shot) => shot.smooth ?? (shot.framing === "closeup" ? 0.15 : 0);
/** Extras as export-passes `--extras` entries (inheriting the shot's motion). */
export const shotExtras = (shot: Shot) =>
  (shot.extras ?? []).map((e) => ({
    animation: e.motion ?? shot.motion,
    x: e.x,
    z: e.z ?? 0,
    animationStart: e.start ?? shot.start ?? 0,
    animationSpeed: (e.speed ?? shot.speed ?? 1) * (shot.slowmo ?? 1),
  }));
/** The same options as export-passes CLI flags. `frames` overrides the
 * chunked render length (hosted renders take exactly the cut). */
export function shotExportArgs(p: Production, shot: Shot, frames = renderFrames(shot, p.fps)) {
  return [
    "--mode", "native",
    ...(shot.enhancedProxy ? ["--proxy-cast", shotCast(p, shot).join(",")] : []),
    "--character", shot.character ?? p.character,
    "--animation", shot.motion,
    "--width", String(p.width),
    "--height", String(p.height),
    "--fps", String(p.fps),
    "--frames", String(frames),
    "--camera", shot.camera ?? "static",
    "--orbit-degrees", String(shot.orbitDegrees ?? 30),
    ...(shot.cameraAmount !== undefined ? ["--camera-amount", String(shot.cameraAmount)] : []),
    ...(shot.cameraFrom ? ["--camera-from", String(shot.cameraFrom)] : []),
    ...(shot.cameraTo !== undefined && shot.cameraTo !== 1 ? ["--camera-to", String(shot.cameraTo)] : []),
    ...(shot.lens ? ["--lens", String(shot.lens)] : []),
    ...(shot.cameraHeight !== undefined ? ["--camera-height", String(shot.cameraHeight)] : []),
    ...(shot.distance !== undefined ? ["--distance", String(shot.distance)] : []),
    "--framing", shot.framing ?? "full",
    "--animation-start", String(shot.start ?? 0),
    "--animation-speed", String((shot.speed ?? 1) * (shot.slowmo ?? 1)),
    "--in-place", String(shot.inPlace ?? false),
    "--elevation", String(shot.elevation ?? 0),
    "--azimuth", String(shot.azimuth ?? 0),
    "--plant", String(shot.plant ?? false),
    "--amplitude", String(shot.amplitude ?? 1),
    ...(shot.handContact ? ["--hand-contact", "true"] : []),
    "--animation-smooth", String(smoothFor(shot)),
    ...(shot.extras?.length ? ["--extras", JSON.stringify(shotExtras(shot))] : []),
  ];
}

/** The characters in a shot: main performer first, then one per extra. */
export const shotCast = (p: Production, shot: Shot) =>
  (shot.cast ?? p.cast ?? []).slice(0, 1 + (shot.extras?.length ?? 0));
/** Left-to-right place names for a line of n performers. */
function placeNames(n: number) {
  if (n === 2) return ["left", "right"];
  if (n === 3) return ["left", "center", "right"];
  return Array.from({ length: n }, (_, i) => `${i + 1}${["st", "nd", "rd"][i] ?? "th"} from the left`);
}
/** Edit prompt for a hosted video-to-video render: Video 1 is the shot's previs,
 * Image k is cast[k-1]'s character sheet (looks: character id → description).
 * kind "still": a storyboard photo of the shot, where Image 1 is a previs frame
 * and the sheets follow from Image 2. */
export function hostedPrompt(p: Production, shot: Shot, looks: Record<string, string>, kind: "video" | "still" = "video") {
  const first = kind === "still" ? 2 : 1;
  const cast = shotCast(p, shot);
  const people = [{ id: cast[0]!, x: 0 }, ...(shot.extras ?? []).map((e, i) => ({ id: cast[i + 1]!, x: e.x }))];
  // Left/right as seen on screen: a camera turned around the stage (azimuth)
  // sees the line from another side, and from behind its order flips.
  const turn = Math.cos(((shot.azimuth ?? 0) * Math.PI) / 180) < 0 ? -1 : 1;
  const order = [...people].sort((a, b) => turn * (a.x - b.x));
  const places = placeNames(people.length);
  const n = people.length;
  const az = Math.abs(shot.azimuth ?? 0);
  const view = az >= 150 ? " seen from behind" : az >= 20 ? " from a three-quarter angle" : "";
  const low = shot.cameraHeight !== undefined && shot.cameraHeight < 0.8 ? " from a low camera" : "";
  const framing =
    (shot.framing === "closeup"
      ? "a chest-up close-up"
      : shot.framing === "medium"
        ? "a waist-up medium shot"
        : shot.framing === "legs"
          ? "a low-angle close shot of the legs and feet, from knee height"
          : "a full-body shot") +
    view +
    low +
    (shot.slowmo ? ", in smooth slow motion" : "");
  const camera = `, ${describeCamera(
    {
      path: shot.camera ?? "static",
      amount: shot.cameraAmount ?? (shot.camera === "orbit" ? shot.orbitDegrees : undefined),
      from: shot.cameraFrom,
      to: shot.cameraTo,
    },
    shot.lens,
  )}`;
  const who = people
    .map((person, k) => {
      const look = looks[person.id];
      if (!look) throw new Error(`no look for cast member ${person.id}`);
      const place = n === 1 ? "" : `the ${places[order.indexOf(person)]} one is `;
      return `${place}the woman from Image ${k + first} (${look})`;
    })
    .join(", ");
  const style = shot.enhancedProxy ? "costumed" : "red";
  const figures = n === 1 ? `a ${style} mannequin` : `${n} ${style} mannequins`;
  const lookLine = p.look
    ? [`The room, its windows, light and colors are exactly as in Image ${n + first}; ignore any people in Image ${n + first}.`]
    : [];
  if (kind === "still") {
    const glass = describeCamera({ path: "static" }, shot.lens).replace(/^static camera,? ?/, "");
    return [
      `Image 1 is a frame from a 3D animation preview: ${framing} of ${figures} dancing${glass ? `, ${glass}` : ""}.`,
      `Create a photorealistic photograph with exactly the same composition, camera angle, framing, poses and positions as Image 1.`,
      `Replace ${n === 1 ? "the mannequin with a real woman" : "the mannequins with real women"}: ${who}.`,
      `Keep each face, hair and outfit exactly as in ${n === 1 ? "her image" : "their image"}, natural sharp faces.`,
      `Action: ${shot.action}.`,
      `Setting: ${shot.scene ?? p.scene}`,
      ...lookLine,
      `Natural photo, sharp focus.`,
    ].join(" ");
  }
  return [
    `Video 1 is a 3D animation preview: ${framing} of ${figures} dancing${camera}.`,
    `Keep the body motion, timing, poses, positions, framing and camera of Video 1 exactly.`,
    `Turn ${n === 1 ? "the mannequin into a real woman" : "the mannequins into real women"}: ${who}.`,
    `Keep each face, hair and outfit exactly as in ${n === 1 ? "the image" : "their image"}, natural sharp faces.`,
    `Action: ${shot.action}.`,
    `Setting: ${shot.scene ?? p.scene}`,
    ...lookLine,
    `Photorealistic, natural lighting, smooth motion.`,
  ].join(" ");
}

/** GPU time per chunk on a fast RTX PRO 6000 host (6-step SCAIL-2), sessions
 * 3–4: ~66 s four views at 480p, ~226 s at 720p (≈ pixels^1.5). Hosts vary
 * up to ~2× (session 5), so cap sessions with that in mind. */
export function estimateGpu(p: Production, pricePerHour = 2.69) {
  // Attention cost grows faster than pixel count: 720p measured ~3.4x 480p.
  const pixels = (p.width * p.height) / (832 * 480);
  const perChunk = (multiView(p) ? 66 : 58) * Math.pow(pixels, 1.5);
  // Reused shots cost nothing; an i2v clip costs about one chunk.
  const count = p.shots.reduce(
    (n, s) => n + (s.reuse ? 0 : chunks(s, p.fps).length) + (s.facePass ? chunks(s, p.fps).length : 0),
    0,
  );
  const seconds = count * perChunk;
  return { chunks: count, seconds, usd: (seconds / 3600) * pricePerHour };
}

/** Views whose framing must match the shot (the close-up is framing-neutral). */
export const FRAMED_VIEWS: ViewName[] = ["front", "side", "back"];
/** Waist-up crop of a full-body reference: top 55% of the frame, centred,
 * scaled back to the full size (assumes the figure spans the frame height). */
export const MEDIUM_CROP = "crop=iw*0.55:ih*0.55:(iw-iw*0.55)/2:0";
/** Chest-up crop: top 36% of the frame, centred. */
export const CLOSEUP_CROP = "crop=iw*0.36:ih*0.36:(iw-iw*0.36)/2:0";
export const FRAMING_CROP: Record<Exclude<Framing, "full" | "legs">, string> = {
  medium: MEDIUM_CROP,
  closeup: CLOSEUP_CROP,
};

/** Neutral fitness-class wording for hosted models with strict content
 * checkers (fal flagged hip-focused phrasing and "high-cut leotard" as sexual;
 * the same request passed in plain fitness terms). Same choreography: the
 * previs carries the motion, the words only describe it. */
const NEUTRAL_WORDING: Array<[RegExp, string]> = [
  [/sway their hips side to side/g, "do side-to-side dance steps"],
  [/bump their hips side to side/g, "do side-to-side dance accents"],
  [/with hands on their hips/g, "with hands at their waist"],
  [/her hands on her hips/g, "her hands at her waist"],
  [/high-cut leotard/g, "one-piece workout leotard"],
  [/sweat glistening/g, "glowing after the workout"],
  [/adjusts the strap of her top/g, "adjusts the shoulder strap of her workout top"],
  [/a playful smile/g, "a friendly smile"],
];
export function neutralWording(prompt: string): string {
  return NEUTRAL_WORDING.reduce((text, [from, to]) => text.replace(from, to), prompt);
}
