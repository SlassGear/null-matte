#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
archive="$scratch/libwebp.tar.gz"
image='emscripten/emsdk@sha256:86537645c51e44899812d29820ee3b64b96c321ebb2aba4416a04ceeb1bcde62'
if [[ $# -eq 1 ]]; then
  cp -- "$1" "$archive"
else
  curl -fLSs -o "$archive" 'https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-1.6.0.tar.gz'
fi
printf '%s  %s\n' 'e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564' "$archive" | sha256sum -c -
mkdir -p "$root/src/codec/vendor"
docker run --rm --network none --user "$(id -u):$(id -g)" --workdir /tmp --env EM_CACHE=/tmp/seq-em-cache \
  --mount "type=bind,source=$archive,target=/input/libwebp.tar.gz,readonly" \
  --mount "type=bind,source=$root/scripts/webp-bridge.c,target=/input/webp-bridge.c,readonly" \
  --mount "type=bind,source=$root/src/codec/vendor,target=/out" \
  "$image" bash -euc '
    tar -xzf /input/libwebp.tar.gz
    src=/tmp/libwebp-1.6.0
    emcmake cmake -S "$src" -B /tmp/webp-build -DCMAKE_BUILD_TYPE=Release \
      -DBUILD_SHARED_LIBS=OFF -DWEBP_ENABLE_SIMD=OFF -DWEBP_USE_THREAD=OFF \
      -DWEBP_BUILD_ANIM_UTILS=OFF -DWEBP_BUILD_CWEBP=OFF -DWEBP_BUILD_DWEBP=OFF \
      -DWEBP_BUILD_GIF2WEBP=OFF -DWEBP_BUILD_IMG2WEBP=OFF -DWEBP_BUILD_VWEBP=OFF \
      -DWEBP_BUILD_WEBPINFO=OFF -DWEBP_BUILD_WEBPMUX=OFF -DWEBP_BUILD_EXTRAS=OFF
    cmake --build /tmp/webp-build --target webp libwebpmux webpdemux --parallel 4
    emcc --no-entry -O3 -I "$src/src" /input/webp-bridge.c \
      /tmp/webp-build/libwebpdemux.a /tmp/webp-build/libwebpmux.a /tmp/webp-build/libwebp.a /tmp/webp-build/libsharpyuv.a \
      -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker -sFILESYSTEM=0 \
      -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_FUNCTIONS=_malloc,_free \
      -sEXPORTED_RUNTIME_METHODS=HEAPU8 -o /out/webp.generated.mjs
    cp "$src/COPYING" /out/LIBWEBP-COPYING
    cp "$src/PATENTS" /out/LIBWEBP-PATENTS
  '
cd "$root/src/codec/vendor"
sha256sum webp.generated.mjs webp.generated.wasm > SHA256SUMS
