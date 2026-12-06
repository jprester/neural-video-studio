import raw from '../../productions/aerobics/production.json';
import { frameCount } from '../timeline/time';
export const production = { ...raw, camera: raw.shots[0]!.camera as 'wide-front' | 'gentle-orbit' };
export const totalFrames = frameCount(production.durationSeconds, production.fps);
