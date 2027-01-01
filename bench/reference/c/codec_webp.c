/* libwebp 1.6.0. Decode (lossy and lossless, scaled via
 * WebPDecoderConfig.options.use_scaling) and encode (lossy methods 4 and 0,
 * lossless effort 0 and the cwebp default). */
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include <webp/decode.h>
#include <webp/encode.h>

#include "refc.h"

#define VER "1.6.0"

static int is_webp(const uint8_t *p, size_t n) { return n >= 12 && !memcmp(p, "RIFF", 4) && !memcmp(p + 8, "WEBP", 4); }

static int decode_webp(const job_t *job, result_t *res) {
    if (!is_webp(job->in, job->in_len)) return REFC_UNSUPPORTED;
    WebPBitstreamFeatures feat;
    if (WebPGetFeatures(job->in, job->in_len, &feat) != VP8_STATUS_OK) return 6;
    if (feat.has_animation) return REFC_UNSUPPORTED;
    int w = feat.width, h = feat.height;

    WebPDecoderConfig cfg;
    if (!WebPInitDecoderConfig(&cfg)) return 6;
    cfg.output.colorspace = MODE_RGBA;
    cfg.options.use_threads = job->threads != 1;
    if (job->want > 0) {
        int longest = w > h ? w : h;
        if (job->want < longest) {
            /* Smallest scaled size whose longest edge is still >= want. */
            double f = (double)job->want / longest;
            int sw = (int)ceil(w * f), sh = (int)ceil(h * f);
            if (sw < 1) sw = 1;
            if (sh < 1) sh = 1;
            cfg.options.use_scaling = 1;
            cfg.options.scaled_width = sw;
            cfg.options.scaled_height = sh;
            w = sw;
            h = sh;
        }
    }
    VP8StatusCode st = WebPDecode(job->in, job->in_len, &cfg);
    if (st != VP8_STATUS_OK) {
        WebPFreeDecBuffer(&cfg.output);
        return 6;
    }
    res->out = cfg.output.u.RGBA.rgba;
    res->out_len = (size_t)cfg.output.u.RGBA.size;
    res->w = cfg.output.width;
    res->h = cfg.output.height;
    res->threads_used = 1;
    return 0;
}

static int encode_webp(const job_t *job, result_t *res, int lossless, int quality, int method) {
    int w = job->in_w, h = job->in_h;
    WebPConfig cfg;
    if (!WebPConfigPreset(&cfg, WEBP_PRESET_DEFAULT, quality)) return 6;
    cfg.lossless = lossless;
    cfg.quality = quality;
    cfg.method = method;
    cfg.thread_level = job->threads != 1;
    if (!WebPValidateConfig(&cfg)) return 6;

    WebPPicture pic;
    if (!WebPPictureInit(&pic)) return 6;
    pic.width = w;
    pic.height = h;
    pic.use_argb = lossless;
    if (!WebPPictureAlloc(&pic)) return 6;
    if (!WebPPictureImportRGBA(&pic, job->in, w * 4)) {
        WebPPictureFree(&pic);
        return 6;
    }
    WebPMemoryWriter wr;
    WebPMemoryWriterInit(&wr);
    pic.writer = WebPMemoryWrite;
    pic.custom_ptr = &wr;
    int ok = WebPEncode(&cfg, &pic);
    WebPPictureFree(&pic);
    if (!ok) {
        WebPMemoryWriterClear(&wr);
        return 6;
    }
    res->out = wr.mem;
    res->out_len = wr.size;
    res->w = w;
    res->h = h;
    res->threads_used = 1;
    return 0;
}

static int encode_lossy_m4(const job_t *job, result_t *res) {
    return encode_webp(job, res, 0, job->quality < 0 ? 75 : job->quality, 4);
}
static int encode_lossy_m0(const job_t *job, result_t *res) {
    return encode_webp(job, res, 0, job->quality < 0 ? 75 : job->quality, 0);
}
static int encode_lossless_default(const job_t *job, result_t *res) {
    return encode_webp(job, res, 1, job->quality < 0 ? 75 : job->quality, 4);
}
static int encode_lossless_fast(const job_t *job, result_t *res) {
    return encode_webp(job, res, 1, 0, 0);
}

static const entry_t entries[] = {
    {"libwebp", "decode", "webp", VER, decode_webp},
    {"libwebp", "encode", "webp", VER, encode_lossy_m4},
    {"libwebp-m0", "encode", "webp", VER, encode_lossy_m0},
    {"libwebp-ll", "encode", "webp", VER, encode_lossless_default},
    {"libwebp-ll-e0", "encode", "webp", VER, encode_lossless_fast},
};

const entry_t *webp_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
