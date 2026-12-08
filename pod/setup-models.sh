#!/usr/bin/env bash
# Download open video-model weights into a ComfyUI install on a rented pod.
# Run INSIDE the pod:  bash setup-models.sh [scail|scail+i2v|i2v|vace|all] [COMFY_DIR]
# File list mirrors ComfyUI's official templates
# (Comfy-Org/workflow_templates: video_wan21_scail2_character_replacement,
#  video_wan_vace_14B_v2v). Weights are public; no tokens are needed.
set -euo pipefail
profile="${1:-all}"
comfy="${2:-}"
if [[ -z "$comfy" ]]; then
  comfy="$(dirname "$(find / -maxdepth 4 -type f -name main.py -path '*ComfyUI*' 2>/dev/null | head -1)")"
fi
[[ -d "$comfy/models" ]] || { echo "ComfyUI models dir not found under '$comfy'"; exit 1; }
echo "ComfyUI: $comfy"

HF=https://huggingface.co
WAN=$HF/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files
KJ=$HF/Kijai/WanVideo_comfy/resolve/main
scail=(
  "diffusion_models $HF/Comfy-Org/SCAIL-2/resolve/main/diffusion_models/wan2.1_14B_SCAIL_2_fp16.safetensors"
  "loras $HF/Comfy-Org/SCAIL-2/resolve/main/loras/wan2.1_SCAIL_2_DPO_lora_bf16.safetensors"
  "loras $KJ/Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors"
  "vae $KJ/Wan2_1_VAE_bf16.safetensors"
  "text_encoders $WAN/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors"
  "clip_vision $WAN/clip_vision/clip_vision_h.safetensors"
  "checkpoints $HF/Comfy-Org/sam3.1/resolve/main/checkpoints/sam3.1_multiplex_fp16.safetensors"
)
# Image-to-video for close-ups: no skeleton, so faces and hands move freely.
# Shares the Lightx2v LoRA, VAE, text encoder and CLIP vision with SCAIL.
i2v_shared=("${scail[2]}" "${scail[3]}" "${scail[4]}" "${scail[5]}")
i2v=(
  "diffusion_models $WAN/diffusion_models/wan2.1_i2v_720p_14B_fp16.safetensors"
)
vace=(
  "diffusion_models $WAN/diffusion_models/wan2.1_vace_14B_fp16.safetensors"
  "diffusion_models $WAN/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors"
  "vae $WAN/vae/wan_2.1_vae.safetensors"
  "text_encoders $WAN/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors"
  "loras $KJ/Wan21_CausVid_14B_T2V_lora_rank32.safetensors"
)
case "$profile" in
  scail) list=("${scail[@]}") ;;
  scail+i2v) list=("${scail[@]}" "${i2v[@]}") ;;
  i2v) list=("${i2v_shared[@]}" "${i2v[@]}") ;;
  vace) list=("${vace[@]}") ;;
  all) list=("${scail[@]}" "${vace[@]}") ;;
  *) echo "profile must be scail, scail+i2v, i2v, vace or all"; exit 1 ;;
esac

start=$(date +%s)
pids=()
declare -A seen=()
for entry in "${list[@]}"; do
  [[ -n "${seen[$entry]:-}" ]] && continue; seen[$entry]=1
  dir="${entry%% *}"; url="${entry#* }"; name="$(basename "$url")"
  target="$comfy/models/$dir/$name"
  mkdir -p "$comfy/models/$dir"
  if [[ -e "$target" ]]; then echo "have $dir/$name"; continue; fi
  # The template's /workspace volume has a 50 GB quota: SCAIL fits, a second
  # 14B fp16 model does not. Put the I2V model on the container disk and link it.
  store="$target"
  [[ "$name" == *i2v* ]] && { mkdir -p /local; store="/local/$name"; }
  ( curl -sSfL --retry 3 -o "$store.part" "$url" && mv "$store.part" "$store" \
      && { [[ "$store" == "$target" ]] || ln -s "$store" "$target"; } \
      && echo "got  $dir/$name" ) &
  pids+=($!)
done
fail=0
for pid in "${pids[@]}"; do wait "$pid" || fail=1; done
echo "downloads finished in $(( $(date +%s) - start )) s"
du -sh "$comfy/models" || true
exit $fail
