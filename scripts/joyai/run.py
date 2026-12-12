"""Offline, single-device JoyAI 1.1 pilot. Default mode only checks local inputs."""
import argparse
import json
import os
from pathlib import Path
import subprocess as sp
import sys
import time

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
WIDTH, HEIGHT = 1248, 720
SIZE = WIDTH * HEIGHT * 3
JOBS = {"E1": "s05b-plain", "E2": "s05b-clay", "E3": "s17-plain", "E4": "s17-clay"}
COUNTS = {"s05b": 48, "s17": 92}
PROMPTS = {
    "s05b": "Replace the animated figure with the same adult instructor from the reference image, wearing a black top and yellow shorts. She smiles naturally throughout the fast high knees.",
    "s17": "Replace the three animated figures with the same adult instructors from the reference image. Keep the striped outfit on the left, red in the center and black and yellow on the right. They smile during synchronized jumping jacks.",
}
COMMON = (" Recreate the sunlit studio from the reference image as live-action footage."
          " Keep the source choreography, timing, framing, positions and camera movement."
          " Preserve each identity through turns, with natural anatomy and moving hair.")


def verify(path, count):
    info = json.loads(sp.check_output([
        "ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,avg_frame_rate,nb_read_frames",
        "-of", "json", str(path)]))["streams"][0]
    if info != dict(width=WIDTH, height=HEIGHT, avg_frame_rate="24/1",
                    nb_read_frames=str(count)):
        raise ValueError(f"{path}: {info}")


def inputs(path, count):
    data = sp.check_output(["ffmpeg", "-v", "error", "-xerror", "-i", str(path),
                            "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
    if len(data) != count * SIZE:
        raise ValueError("Unexpected decoded length")
    for start in range(0, len(data), SIZE):
        yield Image.frombytes("RGB", (WIDTH, HEIGHT), data[start:start + SIZE])


def stream(session, frames, count):
    # Submit at most two chunks at a time. Never use live camera frame dropping.
    received = 0

    def receive():
        nonlocal received
        result = session.wait_async_result(timeout=120)
        if result is None:
            raise TimeoutError("No JoyAI output for 120s")
        # In lossless_output mode the upstream 'jpegs' field holds raw RGB arrays.
        pixels = result.jpegs
        valid = len(pixels) if result.valid_count is None else result.valid_count
        if not 0 < valid <= len(pixels) or len(result.source_metas) != len(pixels):
            raise ValueError("Malformed output chunk")
        for frame, meta in zip(pixels[:valid], result.source_metas[:valid]):
            if meta["seq"] != received or frame.shape != (HEIGHT, WIDTH, 3) or frame.dtype != np.uint8:
                raise ValueError(f"Unexpected output at frame {received}")
            received += 1
            yield frame

    try:
        for i, image in enumerate(frames):
            while session.inflight_chunks() >= 2:
                yield from receive()
            session.push_frame(image, {"seq": i, "t_capture_ms": i * 1000 / 24},
                               drain_results=False)
        session.flush_pending()
        while session.inflight_chunks():
            yield from receive()
        if received != count:
            raise ValueError(f"Got {received} frames, expected {count}")
    finally:
        session.close()


def load_runtime():
    os.environ.update(JOYOMNI_FP8_IMG="0", JOYOMNI_FP8_TXT="0", JOYOMNI_FA4_ATTN="0",
                      JOYOMNI_SAGE_ATTN="0", JOYOMNI_CUDA_GRAPH="0", HF_HUB_OFFLINE="1",
                      JOYOMNI_SKIP_LOAD_WARMUP="1", TORCH_COMPILE_DISABLE="1")
    sys.path.insert(0, str(ROOT / "joy/deploy"))
    from xvideo.serving.joyomni_streaming import JoyOmniRuntime, StreamingSettings
    weights = ROOT / "weights"
    runtime = JoyOmniRuntime.load(
        str(weights / "joy/dit/joyai_video_edit_dit_1101_face++.pth"),
        vae_ckpt=str(weights / "joy/vae"), text_encoder_ckpt=str(weights / "mimo"),
        device="cuda:0", vae_device="cuda:0", postprocess_device="cuda:0",
        warmup_width=WIDTH, warmup_height=HEIGHT, seed=42)
    runtime.lossless_output = True
    return runtime, StreamingSettings(width=WIDTH, height=HEIGHT, seed=42, num_inference_steps=2)


def encode(dest, frames, count):
    partial = dest.with_suffix(".partial.mp4")
    with sp.Popen(["ffmpeg", "-v", "error", "-n", "-f", "rawvideo", "-pix_fmt", "rgb24",
                   "-s", f"{WIDTH}x{HEIGHT}", "-r", "24", "-i", "-", "-an", "-c:v",
                   "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(partial)],
                  stdin=sp.PIPE) as encoder:
        for frame in frames:
            encoder.stdin.write(frame.tobytes())
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("FFmpeg failed")
    verify(partial, count)
    partial.rename(dest)


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--run", nargs="+", choices=list(JOBS))
    args = parser.parse_args()
    jobs = args.run or list(JOBS)
    if len(set(jobs)) != len(jobs):
        parser.error("Duplicate job")
    for job in jobs:
        name = JOBS[job]
        shot = name.split("-")[0]
        verify(ROOT / f"{name}.mp4", COUNTS[shot])
        with Image.open(ROOT / f"{shot}.png") as ref:
            ref.verify()
        dest = ROOT / f"{job}-{name}.mp4"
        if args.run and (dest.exists() or dest.with_suffix(".partial.mp4").exists()):
            raise FileExistsError(dest)
        print(job, name, COUNTS[shot], "frames at 24 fps", flush=True)
    if not args.run:
        return
    start = time.monotonic()
    runtime, settings = load_runtime()
    print("Load seconds", time.monotonic() - start, flush=True)
    for job in jobs:
        start = time.monotonic()
        name = JOBS[job]
        shot = name.split("-")[0]
        count = COUNTS[shot]
        with Image.open(ROOT / f"{shot}.png") as ref:
            session = runtime.create_v2v_session(PROMPTS[shot] + COMMON,
                                                 settings=settings, ref_image=ref.convert("RGB"))
        frames = inputs(ROOT / f"{name}.mp4", count)
        encode(ROOT / f"{job}-{name}.mp4", stream(session, frames, count), count)
        print(job, "verified, seconds", time.monotonic() - start, flush=True)


if __name__ == "__main__":
    main()
