#!/bin/sh
set -eu
if [ "$#" -lt 2 ]; then
  echo "usage: voice/scripts/measure.sh <assistant name> <wake phrase with {nome}> [more phrases...]" >&2
  exit 2
fi
uv="$(cd "$(dirname "$0")" && pwd)/uv.sh"
name=$1
shift
count=$#
while [ "$count" -gt 0 ]; do
  set -- "$@" --phrase "$1"
  shift
  count=$((count - 1))
done
module() {
  "$uv" run python -m "$@"
}
measured() {
  label=$1
  shift
  module assistant_voice.measurement.measured "$label" "$@"
}
module assistant_voice.measurement.render --name "$name" "$@"
module assistant_voice.measurement.bench_whisper large --name "$name"
module assistant_voice.measurement.bench_whisper small --name "$name"
measured kokoro-cpu assistant_voice.measurement.bench_kokoro --device cpu
module assistant_voice.measurement.bench_wake stream
measured wake-detector assistant_voice.measurement.bench_wake detector
measured wake-listener assistant_voice.measurement.bench_wake listener --name "$name" --glossary "$@"
module assistant_voice.measurement.bench_wake listener --name "$name" --label wake-listener-plain "$@"
module assistant_voice.measurement.bench_wake check --model large --name "$name" --glossary "$@"
module assistant_voice.measurement.bench_wake check --model small --name "$name" --glossary "$@"
measured combined assistant_voice.measurement.bench_combined
module assistant_voice.measurement.bench_dictation
module assistant_voice.measurement.bench_playback_rate
module assistant_voice.measurement.bench_voice_process --name "$name"
module assistant_voice.measurement.bench_english render
module assistant_voice.measurement.bench_english hearing
module assistant_voice.measurement.bench_english speaking
module assistant_voice.measurement.bench_english sweep
