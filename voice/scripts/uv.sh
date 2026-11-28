#!/bin/sh
set -eu
voice_dir=$(cd "$(dirname "$0")/.." && pwd)
root_dir=$(cd "$voice_dir/.." && pwd)
export UV_CACHE_DIR="${ASSISTANT_VOICE_UV_CACHE:-$root_dir/.local/uv-cache}"
export UV_PROJECT_ENVIRONMENT="$root_dir/.local/voice-venv"
export ASSISTANT_VOICE_HOME="$root_dir/.local"
export ASSISTANT_VOICE_MODELS="${ASSISTANT_VOICE_MODELS:-$root_dir/.local/assistant-models}"
export HF_HUB_OFFLINE=1
export HF_HOME="$root_dir/.local/hf-home"
uv_bin=$(command -v uv || echo "$HOME/.local/bin/uv")
exec "$uv_bin" --project "$voice_dir" "$@"
