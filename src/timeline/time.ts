export function frameCount(duration: number, fps: number): number {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isInteger(fps) || fps <= 0) throw new Error('Invalid duration or FPS');
  const count = duration * fps;
  if (Math.abs(count - Math.round(count)) > 1e-8) throw new Error('Duration must span whole frames');
  return Math.round(count);
}
export function frameTime(frame: number, fps: number): number {
  if (!Number.isInteger(frame) || frame < 0 || !Number.isInteger(fps) || fps <= 0) throw new Error('Invalid frame or FPS');
  return frame / fps;
}
export function beatAt(time: number, bpm: number): number { return time * bpm / 60; }
