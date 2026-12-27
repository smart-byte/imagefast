/* AVIF and HEIC in software.
 *  libavif 1.4.2 with libaom 3.14.1 and SVT-AV1 4.3.0 as encoders, in 4:2:0 with 8 bits. The name says the speed;
 *  presets of SVT-AV1 above 10 write the same stills as 10.
 *  libavif 1.4.2 with dav1d 1.5.1 (AV1 decoder selected explicitly, NEON asm on).
 *  It converts between RGBA and 4:2:0 with libyuv 1999, by its defaults: chroma averaged one way, bilinear the other.
 *  libheif 1.20.2 with the built-in libde265 1.0.16 HEVC decoder (HEIC), and with dav1d for AVIF: unlike libavif it decodes
 *  the tiles of a grid side by side.
 * --want: libheif takes the smallest embedded thumbnail whose longest edge is >= want;
 *         libavif has no reduced-size path here and ignores it.
 * --threads: libavif maxThreads, for dav1d, the encoders and the conversion to RGBA. That one stays on one thread for 4:2:0
 *            with bilinear chroma, and so does the conversion from RGBA. libheif max decoding threads. 0 is every core. */
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <avif/avif.h>
#include <libheif/heif.h>

#include "refc.h"

#define AVIF_VER "1.4.2+dav1d-1.5.1+libyuv-1999"
#define AOM_VER "3.14.1+libavif-1.4.2+libyuv-1999"
#define SVT_VER "4.3.0+libavif-1.4.2+libyuv-1999"
#define HEIF_VER "1.20.2+libde265-1.0.16"
#define HEIF_AVIF_VER "1.20.2+dav1d-1.5.1"

static int is_avif(const uint8_t *p, size_t n) { return n >= 12 && !memcmp(p + 4, "ftypavif", 8); }
static int is_heic(const uint8_t *p, size_t n) {
    return n >= 12 && !memcmp(p + 4, "ftyp", 4) && (!memcmp(p + 8, "heic", 4) || !memcmp(p + 8, "heix", 4) ||
                                                    !memcmp(p + 8, "mif1", 4) || !memcmp(p + 8, "msf1", 4));
}

static int decode_avif(const job_t *job, result_t *res) {
    if (!is_avif(job->in, job->in_len)) return REFC_UNSUPPORTED;
    avifDecoder *dec = avifDecoderCreate();
    if (!dec) return 6;
    int rc = 6;
    avifRGBImage rgb;
    dec->codecChoice = AVIF_CODEC_CHOICE_DAV1D;
    dec->maxThreads = job->threads == 1 ? 1 : (job->threads > 0 ? job->threads : (int)sysconf(_SC_NPROCESSORS_ONLN));
    if (avifDecoderSetIOMemory(dec, job->in, job->in_len) != AVIF_RESULT_OK) goto done;
    if (avifDecoderParse(dec) != AVIF_RESULT_OK) goto done;
    if (avifDecoderNextImage(dec) != AVIF_RESULT_OK) goto done;
    avifRGBImageSetDefaults(&rgb, dec->image);
    rgb.format = AVIF_RGB_FORMAT_RGBA;
    rgb.depth = 8;
    rgb.maxThreads = dec->maxThreads;
    rgb.rowBytes = rgb.width * 4;
    size_t n = (size_t)rgb.rowBytes * rgb.height;
    rgb.pixels = malloc(n);
    if (!rgb.pixels) goto done;
    if (avifImageYUVToRGB(dec->image, &rgb) != AVIF_RESULT_OK) {
        free(rgb.pixels);
        goto done;
    }
    res->out = rgb.pixels;
    res->out_len = n;
    res->w = (int)rgb.width;
    res->h = (int)rgb.height;
    res->threads_used = dec->maxThreads;
    rc = 0;
done:
    avifDecoderDestroy(dec);
    return rc;
}

static int decode_heif(const job_t *job, result_t *res) {
    struct heif_context *ctx = heif_context_alloc();
    if (!ctx) return 6;
    int rc = 6;
    struct heif_image_handle *h = NULL, *pick = NULL;
    struct heif_image *img = NULL;
    struct heif_decoding_options *opt = NULL;
    // To libheif 0 means the main thread only.
    int threads = job->threads > 0 ? job->threads : (int)sysconf(_SC_NPROCESSORS_ONLN);
    heif_context_set_max_decoding_threads(ctx, threads);
    if (heif_context_read_from_memory_without_copy(ctx, job->in, job->in_len, NULL).code) goto done;
    if (heif_context_get_primary_image_handle(ctx, &h).code) goto done;
    pick = h;
    if (job->want > 0) {
        heif_item_id ids[64];
        int nthumb = heif_image_handle_get_list_of_thumbnail_IDs(h, ids, 64);
        int best = 0;
        for (int i = 0; i < nthumb; i++) {
            struct heif_image_handle *t = NULL;
            if (heif_image_handle_get_thumbnail(h, ids[i], &t).code) continue;
            int tw = heif_image_handle_get_width(t), th = heif_image_handle_get_height(t);
            int longest = tw > th ? tw : th;
            if (longest >= job->want && (!best || longest < best)) {
                if (pick != h) heif_image_handle_release(pick);
                pick = t;
                best = longest;
                continue;
            }
            heif_image_handle_release(t);
        }
    }
    opt = heif_decoding_options_alloc();
    if (heif_decode_image(pick, &img, heif_colorspace_RGB, heif_chroma_interleaved_RGBA, opt).code) goto done;
    int stride = 0;
    const uint8_t *p = heif_image_get_plane_readonly(img, heif_channel_interleaved, &stride);
    int w = heif_image_get_width(img, heif_channel_interleaved);
    int hh = heif_image_get_height(img, heif_channel_interleaved);
    if (!p) goto done;
    size_t row = (size_t)w * 4;
    res->out = malloc(row * hh);
    if (!res->out) goto done;
    for (int y = 0; y < hh; y++) memcpy(res->out + row * y, p + (size_t)stride * y, row);
    res->out_len = row * hh;
    res->w = w;
    res->h = hh;
    res->threads_used = threads;
    rc = 0;
done:
    if (opt) heif_decoding_options_free(opt);
    if (img) heif_image_release(img);
    if (pick && pick != h) heif_image_handle_release(pick);
    if (h) heif_image_handle_release(h);
    heif_context_free(ctx);
    return rc;
}

static int decode_heic(const job_t *j, result_t *r) { return is_heic(j->in, j->in_len) ? decode_heif(j, r) : REFC_UNSUPPORTED; }
/* libheif cannot tell dav1d how many threads to use, and dav1d takes every core. So there is no number for one. */
static int decode_avif_heif(const job_t *j, result_t *r) {
    return is_avif(j->in, j->in_len) && j->threads != 1 ? decode_heif(j, r) : REFC_UNSUPPORTED;
}

static int encode_avif(const job_t *job, result_t *res, avifCodecChoice codec, int speed) {
    avifImage *image = avifImageCreate((uint32_t)job->in_w, (uint32_t)job->in_h, 8, AVIF_PIXEL_FORMAT_YUV420);
    avifEncoder *enc = avifEncoderCreate();
    avifRWData file = AVIF_DATA_EMPTY;
    int rc = 6;
    if (!image || !enc) goto done;
    image->colorPrimaries = AVIF_COLOR_PRIMARIES_BT709;
    image->transferCharacteristics = AVIF_TRANSFER_CHARACTERISTICS_SRGB;
    image->matrixCoefficients = AVIF_MATRIX_COEFFICIENTS_BT601;
    avifRGBImage rgb;
    avifRGBImageSetDefaults(&rgb, image);
    rgb.format = AVIF_RGB_FORMAT_RGBA;
    rgb.depth = 8;
    rgb.pixels = (uint8_t *)job->in;
    rgb.rowBytes = (uint32_t)job->in_w * 4;
    /* Row by row, so that the compiler can use SIMD. */
    rgb.ignoreAlpha = AVIF_TRUE;
    for (int y = 0; y < job->in_h && rgb.ignoreAlpha; y++) {
        const uint8_t *row = rgb.pixels + (size_t)y * rgb.rowBytes;
        uint8_t all = 255;
        for (uint32_t x = 3; x < rgb.rowBytes; x += 4) all &= row[x];
        rgb.ignoreAlpha = all == 255;
    }
    if (avifImageRGBToYUV(image, &rgb) != AVIF_RESULT_OK) goto done;
    enc->codecChoice = codec;
    enc->speed = speed;
    enc->quality = enc->qualityAlpha = job->quality < 0 ? 60 : job->quality;
    enc->maxThreads = job->threads > 0 ? job->threads : (int)sysconf(_SC_NPROCESSORS_ONLN);
    enc->autoTiling = AVIF_TRUE;
    if (avifEncoderWrite(enc, image, &file) != AVIF_RESULT_OK) goto done;
    res->out = malloc(file.size);
    if (!res->out) goto done;
    memcpy(res->out, file.data, file.size);
    res->out_len = file.size;
    res->w = job->in_w;
    res->h = job->in_h;
    res->threads_used = enc->maxThreads;
    rc = 0;
done:
    avifRWDataFree(&file);
    if (enc) avifEncoderDestroy(enc);
    if (image) avifImageDestroy(image);
    return rc;
}

static int encode_aom6(const job_t *j, result_t *r) { return encode_avif(j, r, AVIF_CODEC_CHOICE_AOM, 6); }
static int encode_aom8(const job_t *j, result_t *r) { return encode_avif(j, r, AVIF_CODEC_CHOICE_AOM, 8); }
static int encode_aom9(const job_t *j, result_t *r) { return encode_avif(j, r, AVIF_CODEC_CHOICE_AOM, 9); }
static int encode_svt8(const job_t *j, result_t *r) { return encode_avif(j, r, AVIF_CODEC_CHOICE_SVT, 8); }
static int encode_svt10(const job_t *j, result_t *r) { return encode_avif(j, r, AVIF_CODEC_CHOICE_SVT, 10); }

static const entry_t entries[] = {
    {"libavif", "decode", "avif", AVIF_VER, decode_avif},
    {"libaom-s6", "encode", "avif", AOM_VER, encode_aom6},
    {"libaom-s8", "encode", "avif", AOM_VER, encode_aom8},
    {"libaom-s9", "encode", "avif", AOM_VER, encode_aom9},
    {"svt-av1-p8", "encode", "avif", SVT_VER, encode_svt8},
    {"svt-av1-p10", "encode", "avif", SVT_VER, encode_svt10},
    {"libheif", "decode", "heic", HEIF_VER, decode_heic},
    {"libheif-avif", "decode", "avif", HEIF_AVIF_VER, decode_avif_heif},
};

const entry_t *avif_heif_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
