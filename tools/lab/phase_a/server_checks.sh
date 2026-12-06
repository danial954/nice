#!/usr/bin/env bash
# REVISION_V2 section 6 checks. Run on the Ferdowsi Cloud server; writes ~/phase_a/checks.txt.
# Stop rules are read by the owner/Claude from the output, nothing here changes the system.
mkdir -p ~/phase_a && cd ~/phase_a
{
echo "== date";            date -u
echo "== os";              grep PRETTY_NAME /etc/os-release; uname -r
echo "== gpu";             nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
echo "== cpu/ram/disk";    nproc; free -g | sed -n 2p; df -h / | tail -1
echo "== python";          python3 --version; python3 -m venv --help >/dev/null 2>&1 && echo "venv ok" || echo "venv MISSING (apt install python3-venv)"
echo "== huggingface.co";  curl -sI -m 15 https://huggingface.co | head -3
echo "== HF file speed";   curl -s -m 60 -o /dev/null -w "%{size_download} bytes, %{speed_download} B/s, http %{http_code}\n" \
                              https://huggingface.co/black-forest-labs/FLUX.1-schnell/resolve/main/ae.safetensors -r 0-100000000
echo "== HF Qwen config";  curl -s -m 15 -o /dev/null -w "http %{http_code}\n" https://huggingface.co/Qwen/Qwen-Image-Edit/resolve/main/model_index.json
echo "== PyPI";            (cd /tmp && python3 -m pip download numpy --no-deps -d /tmp/pipchk -q 2>&1 | tail -2; ls /tmp/pipchk 2>/dev/null)
echo "== github.com";      curl -sI -m 15 https://github.com | head -1
echo "== apt";             (apt-get --version | head -1)
echo "== libs for mediapipe"; ldconfig -p | grep -E "libGLESv2|libEGL" | head -2 || echo "missing: apt install libgles2 libegl1"
} 2>&1 | tee checks.txt
echo
echo "Saved to ~/phase_a/checks.txt. Still to find out on the panel (not scriptable):"
echo " - does a STOPPED server still bill for disk? - real RTX 4090 stock for 16c/32GB."
