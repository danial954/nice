#!/usr/bin/env bash
# One-time (resumable) server setup: venv + libraries + model weights. Safe to re-run.
# If huggingface.co is blocked, export HF_ENDPOINT=<mirror> before running (see README).
set -euo pipefail
cd ~/phase_a
export HF_HOME=~/phase_a/hf
command -v python3 >/dev/null
# System packages first (fresh images have empty package lists). libgles2/libegl1/libgl1 are
# needed by MediaPipe; a failure here stops the script instead of failing later in "prep".
apt-get update -qq
apt-get install -y -qq python3-venv libgles2 libegl1 libgl1
[ -d venv ] || python3 -m venv venv
. venv/bin/activate
pip install -q --upgrade pip
# torch from PyPI ships CUDA 12 wheels that work on a 4090 driver >= 535
pip install -q torch torchvision
pip install -q "diffusers>=0.35" "transformers>=4.51" accelerate bitsandbytes sentencepiece protobuf \
    huggingface_hub safetensors mediapipe opencv-python-headless pillow numpy
python - <<'PY'
import torch, diffusers, transformers
print("torch", torch.__version__, "cuda", torch.cuda.is_available(), torch.cuda.get_device_name(0))
print("diffusers", diffusers.__version__, "transformers", transformers.__version__)
PY
# weights (Apache-2.0 only). Resumable; ~58 GB for Qwen-Image-Edit in bf16 shards + ~34 GB FLUX.
# FLUX.1-schnell also ships the same weights as single files at the repo root
# (flux1-schnell.safetensors ~24 GB, ae.safetensors); diffusers only reads the sub-folders.
python - <<'PY'
from huggingface_hub import snapshot_download
skip = {"black-forest-labs/FLUX.1-schnell": ["flux1-schnell.safetensors", "ae.safetensors", "*.png", "*.jpg"],
        "Qwen/Qwen-Image-Edit": ["*.png", "*.jpg"]}
for repo, ignore in skip.items():
    print("downloading", repo, flush=True)
    snapshot_download(repo, max_workers=4, ignore_patterns=ignore)
PY
df -h / | tail -1
echo "setup done"
