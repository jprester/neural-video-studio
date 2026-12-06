import { useEffect, useMemo, useRef, useState } from "react";
import { createRealisticRenderer } from "../rendering/realistic";
import {
  chunks,
  estimateGpu,
  multiView,
  promptFor,
  shotAt,
  shotRenderOptions,
  timeline,
  totalCutFrames,
  validateProduction,
  type Production,
  type Shot,
} from "../timeline/shotList";

declare const __ASSET_ROOT__: string, __MEDIA_ROOT__: string;
const asset = (file: string) => `/@fs/${encodeURI(`${__ASSET_ROOT__}/${file}`)}`;
const media = (file: string) => `/@fs/${encodeURI(`${__MEDIA_ROOT__}/${file}`)}`;

// Every shots/*.json is a production; edits hot-reload into the previs.
const files = import.meta.glob<Production>("../../shots/*.json", {
  eager: true,
  import: "default",
});
const productions = Object.entries(files)
  .map(([path, p]) => {
    const name = path.split("/").pop()!.replace(/\.json$/, "");
    try {
      return { name, production: validateProduction(p), error: null };
    } catch (e) {
      return { name, production: p, error: (e as Error).message };
    }
  })
  .sort((a, b) => a.name.localeCompare(b.name));

type Engine = Awaited<ReturnType<typeof createRealisticRenderer>> & {
  canvas: HTMLCanvasElement;
};
// One renderer per shot (own WebGL canvas), created on first view. The shot's
// options key the cache, so editing a shot re-fits its camera.
const engines = new Map<string, Promise<Engine>>();
function engineFor(p: Production, shot: Shot) {
  const options = shotRenderOptions(p, shot, asset);
  const key = JSON.stringify(options);
  let engine = engines.get(key);
  if (!engine) {
    const canvas = document.createElement("canvas");
    engine = createRealisticRenderer(canvas, options).then((e) => Object.assign(e, { canvas }));
    engines.set(key, engine);
  }
  return engine;
}

const seconds = (frames: number, fps: number) => (frames / fps).toFixed(2);

export function App() {
  const [selected, setSelected] = useState(productions[0]?.name ?? "");
  const entry = productions.find((p) => p.name === selected);
  if (!entry)
    return (
      <main>
        <p>No productions in shots/. Add one (see docs/SHOT_LISTS.md).</p>
      </main>
    );
  return (
    <Previs
      key={entry.name}
      name={entry.name}
      production={entry.production}
      error={entry.error}
      onSelect={setSelected}
    />
  );
}

function Previs({
  name,
  production: p,
  error,
  onSelect,
}: {
  name: string;
  production: Production;
  error: string | null;
  onSelect: (name: string) => void;
}) {
  const view = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const total = totalCutFrames(p);
  const entries = useMemo(() => timeline(p), [p]);
  const current = shotAt(p, Math.min(frame, total - 1));
  const estimate = estimateGpu(p);

  // Draw the current frame: evaluate the shot's renderer at its local frame
  // (the same deterministic evaluation the exporter uses), then blit.
  useEffect(() => {
    if (error) return;
    let cancelled = false;
    const promise = engineFor(p, current.shot);
    const timer = setTimeout(() => !cancelled && setLoading(true), 120);
    promise
      .then((engine) => {
        if (cancelled) return;
        engine.render(current.local, "native");
        view.current!.getContext("2d")!.drawImage(engine.canvas, 0, 0);
        setRenderError(null);
      })
      .catch((e: Error) => !cancelled && setRenderError(e.message))
      .finally(() => {
        clearTimeout(timer);
        if (!cancelled) setLoading(false);
      });
    // Warm the next shot so playback crosses the cut without a stall.
    const next = entries[current.index + 1];
    if (next) void engineFor(p, next.shot).catch(() => undefined);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [p, current.shot, current.local, current.index, entries, error]);

  // Real-time playback for viewing only; exports step frames explicitly.
  useEffect(() => {
    if (!playing) return;
    const initial = frame;
    let start: number | undefined;
    let handle = 0;
    const tick = (now: number) => {
      start ??= now;
      setFrame((initial + Math.floor(((now - start) * p.fps) / 1000)) % total);
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const ref = p.performer.reference;
  return (
    <main className="previs">
      <header>
        <span className="eyebrow">NEURAL VIDEO STUDIO / SHOT-LIST PREVIS</span>
        <h1>
          {productions.length > 1 ? (
            <select value={name} onChange={(e) => onSelect(e.target.value)} aria-label="Production">
              {productions.map((x) => (
                <option key={x.name} value={x.name}>{x.production.title}</option>
              ))}
            </select>
          ) : (
            p.title
          )}
        </h1>
        <p>
          shots/{name}.json · {p.shots.length} shots · {seconds(total, p.fps)} s · {p.width}×{p.height} @ {p.fps} fps ·{" "}
          {estimate.chunks} GPU chunks ≈ {(estimate.seconds / 60).toFixed(0)} min, ${estimate.usd.toFixed(2)}
        </p>
      </header>
      {error && <pre className="error">{error}</pre>}
      <div className="viewport" style={{ aspectRatio: `${p.width} / ${p.height}` }}>
        <canvas ref={view} width={p.width} height={p.height} aria-label={`Previs of shot ${current.shot.id}`} />
        {loading && <div className="overlay">Loading {current.shot.id}…</div>}
        {renderError && <div className="overlay error">{renderError}</div>}
      </div>
      <section className="transport">
        <button onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
        <button onClick={() => { setPlaying(false); setFrame(0); }}>Restart</button>
        <output>
          {seconds(frame, p.fps)} s <span>/ {seconds(total, p.fps)} s · frame {frame}</span>
        </output>
        <input aria-label="Timeline" type="range" min={0} max={total - 1} value={frame}
          onChange={(e) => { setPlaying(false); setFrame(Number(e.target.value)); }} />
      </section>
      <ol className="shots">
        {entries.map((e, i) => (
          <li key={e.shot.id} style={{ flexGrow: e.frames }}>
            <button className={i === current.index ? "active" : ""}
              onClick={() => { setPlaying(false); setFrame(e.startFrame); }}>
              <strong>{e.shot.id}</strong>
              <span>{e.shot.duration} s · {e.shot.framing ?? "full"} · {e.shot.camera === "orbit" ? `orbit ${e.shot.orbitDegrees ?? 30}°` : "static"}</span>
            </button>
          </li>
        ))}
      </ol>
      <section className="details">
        <div>
          <h2>{current.shot.id}</h2>
          <dl>
            <dt>Motion</dt>
            <dd>{current.shot.motion} from {current.shot.start ?? 0} s{current.shot.inPlace ? " · in place" : ""}</dd>
            <dt>Chunks</dt>
            <dd>{chunks(current.shot, p.fps).length} × 81 frames (shot frame {current.local})</dd>
            <dt>Prompt</dt>
            <dd>{promptFor(p, current.shot)}</dd>
          </dl>
        </div>
        <div>
          <h2>Performer</h2>
          <div className="refs">
            {(Object.entries(ref) as Array<[string, string]>).map(([viewName, file]) => (
              <figure key={viewName}><img src={media(file)} alt={`${viewName} reference`} title={file} /><figcaption>{viewName}</figcaption></figure>
            ))}
          </div>
          <p>{multiView(p) ? "4-view reference (multiview workflows)" : "front reference only"}</p>
          <h2>Make it</h2>
          <pre>{`yarn shots:compile shots/${name}.json\nyarn comfy:batch …/productions/${name}/session.json --server URL\nyarn shots:assemble shots/${name}.json`}</pre>
        </div>
      </section>
      <footer>
        Previs evaluates the same frames as the GPU export · CMU motion capture (mocap.cs.cmu.edu) · <a href="/steptouch.html">early step-touch proxy</a>
      </footer>
    </main>
  );
}
