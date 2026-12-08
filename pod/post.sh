#!/usr/bin/env bash
# Post-process an assembled production ON THE POD:
#   split at the cuts -> SeedVR2 upscale each shot -> rejoin -> RIFE to 2x fps.
# Shots are upscaled separately so SeedVR2's temporal batch never blends across a cut.
#   bash post.sh /workspace/x/final.mp4 /workspace/x/cuts.txt /workspace/x/final-up.mp4
# Needs: ComfyUI-SeedVR2_VideoUpscaler (CLI), ComfyUI-Frame-Interpolation + rife47.pth, interp.py.
set -euo pipefail
src="$1"; cuts="$2"; dst="$3"
model="${SEEDVR2_MODEL:-seedvr2_ema_3b_fp16.safetensors}"
height="${UPSCALE_HEIGHT:-1408}"
PY=/workspace/runpod-slim/ComfyUI/.venv-cu132/bin/python
SV=/workspace/runpod-slim/ComfyUI/custom_nodes/ComfyUI-SeedVR2_VideoUpscaler
for _ in $(seq 1 90); do grep -qs POST-TOOLS-OK /workspace/post-setup.log && break; sleep 10; done
grep -qs POST-TOOLS-OK /workspace/post-setup.log || { echo "POST TOOLS FAIL: see /workspace/post-setup.log"; exit 1; }
mkdir -p /local; work=$(mktemp -d /local/post.XXXX)
total=$(ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=nb_read_frames -of csv=p=0 "$src")
IFS=, read -ra cut <<< "$(tr -d ' \n' < "$cuts")"
bounds=(0 "${cut[@]}" "$total")
echo "post: $total frames, $(( ${#bounds[@]} - 1 )) shots, $model at ${height}p"

for ((i = 0; i < ${#bounds[@]} - 1; i++)); do
  a=${bounds[$i]}; b=${bounds[$((i + 1))]}; n=$((b - a)); seg=$(printf "%s/s%02d" "$work" "$i")
  ffmpeg -v error -y -i "$src" -vf "trim=start_frame=$a:end_frame=$b,setpts=PTS-STARTPTS" -an \
    -c:v libx264 -crf 10 -pix_fmt yuv420p "$seg.mp4"
  batch=$(( (n - 1 + 3) / 4 * 4 + 1 ))   # smallest 4k+1 >= n: one batch per shot
  (cd "$SV" && "$PY" inference_cli.py "$seg.mp4" --output "$seg-up.mp4" --dit_model "$model" \
    --model_dir /local/seedvr2 --resolution "$height" --batch_size "$batch" \
    --color_correction lab --vae_decode_tiled --video_backend ffmpeg > "$seg.log" 2>&1) || { echo "SEEDVR2 FAIL shot $i"; tail -5 "$seg.log"; exit 1; }
  got=$(ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=nb_read_frames -of csv=p=0 "$seg-up.mp4")
  echo "shot $i: frames $a-$b ($n) -> $got"
  echo "file '$seg-up.mp4'" >> "$work/list.txt"
done

ffmpeg -v error -y -f concat -safe 0 -i "$work/list.txt" -i "$src" -map 0:v -map "1:a?" -c:v libx264 -crf 14 \
  -pix_fmt yuv420p -c:a copy "$work/up.mp4"
"$PY" /workspace/interp.py "$work/up.mp4" "$dst" --cuts "$(tr -d ' \n' < "$cuts")"
echo "POST-OK $dst"
