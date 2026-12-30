#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "Usage: narrate.sh script.txt voiceover.wav [voice.wav]" >&2
  exit 2
fi
script=$1
output=$2
voice=$(realpath "${3:-$(dirname "$(realpath "$0")")/australian-woman.wav}")
transcript=${voice%.*}.txt
for file in "$script" "$voice" "$transcript"; do
  [ -s "$file" ] || { echo "Missing or empty: $file" >&2; exit 2; }
done
mapfile -t paragraphs < <(jq -Rsc 'splits("\\n\\s*\\n") | gsub("\\s+"; " ") | ltrimstr(" ") | rtrimstr(" ") | select(. != "")' "$script")
[ ${#paragraphs[@]} -gt 0 ] || { echo "No text in $script" >&2; exit 2; }

release=https://github.com/0xShug0/audio.cpp/releases/download/v0.9.10-preview/audio-v0.9.10-preview
model=https://huggingface.co/pentacoxian-dev/drama3-small-GGUF/resolve/4a3078e885344bb9b24d511cec389d2726854d15/drama3-small-IQ3_XXS.gguf
needed_mib=10800
cache=${XDG_CACHE_HOME:-$HOME/.cache}/create-voice
weights=$cache/$(basename "$model")
mkdir -p "$cache"
work=$(mktemp -d)
server=
trap '[ -z "$server" ] || { kill "$server"; wait "$server"; } 2>/dev/null || true; rm -rf "$work"' EXIT

exec 9>"$cache/lock"
flock -n 9 || { echo "Waiting for another voiceover to finish" >&2; flock 9; }

if [ ! -e "$cache/runtime" ]; then
  echo "Downloading the speech server (about 1 GB)" >&2
  rm -rf "$cache/runtime.part"
  mkdir "$cache/runtime.part"
  curl -fsSL "$release-bin-ubuntu-x64-cuda13.0-colab.tar.gz" | tar xz -C "$cache/runtime.part"
  curl -fsSL "$release-cudart-ubuntu-x64-cuda13.3.tar.gz" | tar xz -C "$cache/runtime.part"
  uv pip install --quiet --target "$cache/runtime.part/nccl" nvidia-nccl-cu13==2.32.7
  mv "$cache/runtime.part" "$cache/runtime"
fi
if [ ! -e "$weights" ]; then
  echo "Downloading the voice model (10.5 GB)" >&2
  curl -fsSL -C - -o "$weights.part" "$model"
  mv "$weights.part" "$weights"
fi

free_mib() { nvidia-smi --id=0 --query-gpu=memory.free --format=csv,noheader,nounits; }
deadline=$((SECONDS + ${NARRATE_WAIT:-600}))
while [ "$(free_mib)" -lt $needed_mib ]; do
  if [ $SECONDS -ge $deadline ]; then
    echo "The graphics card has $(free_mib) MiB free and this needs $needed_mib. In use by:" >&2
    nvidia-smi --query-compute-apps=pid,name,used_memory --format=csv,noheader >&2
    exit 1
  fi
  echo "Waiting for room on the graphics card" >&2
  sleep 10
done

nccl=$cache/runtime/nccl/nvidia/nccl/lib
LD_LIBRARY_PATH=$cache/runtime:$nccl "$cache/runtime/audiocpp_server" \
  --host "unix:$work/socket" --no-ui --backend cuda --threads 8 \
  --model "$weights" --family fish_drama3 --model-id voice --task tts --mode streaming \
  --session-option moe_cpu_expert_layers=0 \
  --session-option fish_drama3.context_length=4096 \
  --session-option fish_drama3.codec_encoder_chunk_samples=65536 \
  >"$work/log" 2>&1 9>&- &
server=$!
fail() { echo "$1" >&2; tail -n 20 "$work/log" >&2; exit 1; }
until curl -fs --unix-socket "$work/socket" http://voice/health >/dev/null; do
  kill -0 "$server" 2>/dev/null || fail "The speech server didn't start"
  sleep 0.5
done

seconds() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
voice_seconds=$(seconds "$voice")
ffmpeg -v error -f lavfi -i anullsrc=r=44100:cl=mono -t 0.4 -c:a pcm_s16le "$work/pause.wav"

for i in "${!paragraphs[@]}"; do
  paragraph=${paragraphs[i]}
  best=$work/$i.wav
  max_seconds=$(jq -n --argjson text "$paragraph" --rawfile transcript "$transcript" --argjson voice_seconds "$voice_seconds" \
    '1.5 + 1.1 * ($text | length) * $voice_seconds / ($transcript | length)')
  for seed in 1 2 3; do
    take=$work/take.wav
    jq -n --argjson input "$paragraph" --rawfile transcript "$transcript" --arg voice "$voice" --argjson seed "$seed" \
      '{model: "voice", input: $input, voice_ref: $voice, reference_text: ($transcript | rtrimstr("\n")), options: {text_chunk_size: 300, max_tokens: 645, seed: $seed}}' |
      curl -sS --fail-with-body --unix-socket "$work/socket" http://voice/v1/audio/speech \
        -H 'content-type: application/json' --data-binary @- -o "$take" ||
      fail "$(head -c 500 "$take" 2>/dev/null)"
    take_seconds=$(seconds "$take")
    if [ ! -e "$best" ] || jq -en "$take_seconds < $best_seconds" >/dev/null; then
      mv "$take" "$best"
      best_seconds=$take_seconds
    fi
    jq -en "$best_seconds <= $max_seconds" >/dev/null && continue 2
  done
  echo "Check paragraph $((i + 1)), which runs longer than its text should (${best_seconds}s): ${paragraph:0:80}" >&2
done

for i in "${!paragraphs[@]}"; do
  [ "$i" = 0 ] || echo "file pause.wav"
  echo "file $i.wav"
done >"$work/list"

even=acompressor=threshold=-24dB:ratio=3:attack=5:release=150
loudness=$(ffmpeg -hide_banner -nostats -f concat -i "$work/list" -af "$even,ebur128=framelog=quiet" -f null - 2>&1 | awk '$1 == "I:" { print $2 }')
ffmpeg -v error -y -f concat -i "$work/list" -af "$even,volume=$(jq -n "-16 - ($loudness)")dB,aresample=48000,alimiter=limit=0.84:level=false" "$output"
echo "$output: $(seconds "$output")s"
