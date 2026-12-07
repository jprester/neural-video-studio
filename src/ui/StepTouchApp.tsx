import { useEffect, useRef, useState } from 'react';
import { createRenderer } from '../rendering/renderer';
import { production, totalFrames } from '../engine/production';
import type { CameraMode } from '../cinematography/camera';
export interface CaptureOptions { width: number; height: number; fps: number; bpm: number; camera: CameraMode }
declare global { interface Window { studio?: { capture(frame: number, options: CaptureOptions): string } } }
export function StepTouchApp() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof createRenderer> | null>(null);
  const [frame, setFrame] = useState(0), [playing, setPlaying] = useState(false);
  const [bpm, setBpm] = useState(production.bpm), [camera, setCamera] = useState<CameraMode>(production.camera);
  useEffect(() => {
    engine.current = createRenderer(canvas.current!, production.resolution[0]!, production.resolution[1]!);
    const captureCanvas = document.createElement('canvas');
    let captureEngine: ReturnType<typeof createRenderer> | undefined;
    let size = '';
    window.studio = { capture(index, options) {
      const key = `${options.width}x${options.height}`;
      if (key !== size) { captureEngine?.dispose(); captureEngine = createRenderer(captureCanvas, options.width, options.height); size = key; }
      captureEngine!.render(index, options.fps, options.bpm, options.camera);
      return captureCanvas.toDataURL('image/png');
    } };
    return () => { delete window.studio; engine.current?.dispose(); captureEngine?.dispose(); };
  }, []);
  useEffect(() => { engine.current?.render(frame, production.fps, bpm, camera); }, [frame, bpm, camera]);
  useEffect(() => {
    if (!playing) return;
    const initial = frame;
    let start: number | undefined;
    let handle = 0;
    const tick = (now: number) => {
      // RAF timestamps describe the animation frame and can precede effect setup.
      // Establish the playback origin in that same clock on the first callback.
      start ??= now;
      const elapsedFrames = Math.floor(Math.max(0, now - start) * production.fps / 1000);
      setFrame((initial + elapsedFrames) % totalFrames);
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
    // Playback owns its starting frame until paused. Offline capture never uses this clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  return <main><header><span className="eyebrow">NEURAL VIDEO STUDIO / LOCAL PREVIS</span><h1>Studio · Step touch</h1><p>One performer. Eight beats. Every frame repeatable.</p></header>
    <div className="viewport"><canvas ref={canvas} aria-label="Articulated performer in a sunlit studio" /></div>
    <section className="transport"><button onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button><button onClick={() => { setPlaying(false); setFrame(0); }}>Restart</button><output>{(frame / production.fps).toFixed(2)} s <span>/ 5.00 s · frame {frame}</span></output><input aria-label="Timeline" type="range" min={0} max={totalFrames - 1} value={frame} onChange={e => { setPlaying(false); setFrame(Number(e.target.value)); }} /></section>
    <section className="settings"><label>Tempo <input aria-label="Tempo BPM" type="number" min="40" max="240" value={bpm} onChange={e => { const n = Number(e.target.value); if (n >= 40 && n <= 240) setBpm(n); }} /> BPM</label><label>Camera <select value={camera} onChange={e => setCamera(e.target.value as CameraMode)}><option value="wide-front">Fixed wide</option><option value="gentle-orbit">Gentle orbit</option></select></label><span>1280 × 720 · 30 FPS · illustrative tempo</span></section>
    <footer>Procedural adult proxy · original choreography · Y up / meters / forward +Z</footer></main>;
}
