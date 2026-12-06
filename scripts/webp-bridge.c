#include <stdint.h>
#include <stdlib.h>
#include <emscripten/emscripten.h>
#include "webp/decode.h"
#include "webp/demux.h"
#include "webp/encode.h"
#include "webp/mux.h"

typedef struct {
  WebPAnimDecoder* decoder;
  WebPAnimInfo info;
  int timestamp;
} SeqDecoder;

typedef struct {
  WebPAnimEncoder* encoder;
  WebPData output;
  int width;
  int height;
} SeqEncoder;

static int valid_size(int width, int height) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 &&
         (uint64_t)width * (uint64_t)height <= 16777216;
}

EMSCRIPTEN_KEEPALIVE SeqDecoder* seq_dec_open(const uint8_t* bytes, size_t size) {
  WebPBitstreamFeatures features;
  if (WebPGetFeatures(bytes, size, &features) != VP8_STATUS_OK ||
      !valid_size(features.width, features.height)) return NULL;
  WebPData data = {bytes, size};
  WebPAnimDecoderOptions options;
  if (!WebPAnimDecoderOptionsInit(&options)) return NULL;
  options.color_mode = MODE_RGBA;
  SeqDecoder* state = calloc(1, sizeof(*state));
  if (state == NULL) return NULL;
  state->decoder = WebPAnimDecoderNew(&data, &options);
  if (state->decoder == NULL || !WebPAnimDecoderGetInfo(state->decoder, &state->info)) {
    WebPAnimDecoderDelete(state->decoder);
    free(state);
    return NULL;
  }
  return state;
}

EMSCRIPTEN_KEEPALIVE int seq_dec_width(const SeqDecoder* s) { return s->info.canvas_width; }
EMSCRIPTEN_KEEPALIVE int seq_dec_height(const SeqDecoder* s) { return s->info.canvas_height; }
EMSCRIPTEN_KEEPALIVE int seq_dec_count(const SeqDecoder* s) { return s->info.frame_count; }
EMSCRIPTEN_KEEPALIVE int seq_dec_loop(const SeqDecoder* s) { return s->info.loop_count; }
EMSCRIPTEN_KEEPALIVE int seq_dec_time(const SeqDecoder* s) { return s->timestamp; }

EMSCRIPTEN_KEEPALIVE const uint8_t* seq_dec_next(SeqDecoder* s) {
  uint8_t* pixels = NULL;
  return WebPAnimDecoderGetNext(s->decoder, &pixels, &s->timestamp) ? pixels : NULL;
}

EMSCRIPTEN_KEEPALIVE void seq_dec_close(SeqDecoder* s) {
  WebPAnimDecoderDelete(s->decoder);
  free(s);
}

EMSCRIPTEN_KEEPALIVE SeqEncoder* seq_enc_open(int width, int height, int loop) {
  WebPAnimEncoderOptions options;
  if (!valid_size(width, height) || !WebPAnimEncoderOptionsInit(&options)) return NULL;
  options.anim_params.loop_count = loop ? 0 : 1;
  options.anim_params.bgcolor = 0;
  SeqEncoder* state = calloc(1, sizeof(*state));
  if (state == NULL) return NULL;
  state->encoder = WebPAnimEncoderNew(width, height, &options);
  if (state->encoder == NULL) {
    free(state);
    return NULL;
  }
  state->width = width;
  state->height = height;
  return state;
}

EMSCRIPTEN_KEEPALIVE int seq_enc_push(SeqEncoder* s, const uint8_t* pixels, int timestamp) {
  WebPConfig config;
  WebPPicture picture;
  if (!WebPConfigInit(&config) || !WebPConfigLosslessPreset(&config, 4) ||
      !WebPPictureInit(&picture)) return 0;
  config.exact = 1;
  picture.use_argb = 1;
  picture.width = s->width;
  picture.height = s->height;
  const int ok = WebPPictureImportRGBA(&picture, pixels, s->width * 4) &&
                 WebPAnimEncoderAdd(s->encoder, &picture, timestamp, &config);
  WebPPictureFree(&picture);
  return ok;
}

EMSCRIPTEN_KEEPALIVE int seq_enc_finish(SeqEncoder* s, int timestamp) {
  return WebPAnimEncoderAdd(s->encoder, NULL, timestamp, NULL) &&
         WebPAnimEncoderAssemble(s->encoder, &s->output);
}

EMSCRIPTEN_KEEPALIVE int seq_enc_size(const SeqEncoder* s) { return s->output.size; }
EMSCRIPTEN_KEEPALIVE const uint8_t* seq_enc_bytes(const SeqEncoder* s) { return s->output.bytes; }

EMSCRIPTEN_KEEPALIVE void seq_enc_close(SeqEncoder* s) {
  WebPDataClear(&s->output);
  WebPAnimEncoderDelete(s->encoder);
  free(s);
}
