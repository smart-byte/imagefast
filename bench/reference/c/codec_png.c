/* PNG: libpng 1.6.59 and libspng 0.7.4, both on zlib-ng. Both encode RGBA8 and decode to straight RGBA8. */
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <png.h>
#include <spng.h>

#include "refc.h"

#define LIBPNG_VER "1.6.59"
#define SPNG_VER "0.7.4"

static int is_png(const uint8_t *p, size_t n) {
    static const uint8_t sig[8] = {0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
    return n >= 8 && memcmp(p, sig, 8) == 0;
}

typedef struct { const uint8_t *p; size_t n, pos; } rd_t;
typedef struct { uint8_t *p; size_t n, cap; } wr_t;

static void rd_fn(png_structp png, png_bytep out, png_size_t len) {
    rd_t *r = png_get_io_ptr(png);
    if (r->pos + len > r->n) png_error(png, "short read");
    memcpy(out, r->p + r->pos, len);
    r->pos += len;
}

static void wr_fn(png_structp png, png_bytep data, png_size_t len) {
    wr_t *w = png_get_io_ptr(png);
    if (w->n + len > w->cap) {
        size_t cap = (w->n + len) * 2;
        uint8_t *q = realloc(w->p, cap);
        if (!q) png_error(png, "oom");
        w->p = q;
        w->cap = cap;
    }
    memcpy(w->p + w->n, data, len);
    w->n += len;
}

static void flush_fn(png_structp png) { (void)png; }

static int decode_libpng(const job_t *job, result_t *res) {
    if (!is_png(job->in, job->in_len)) return REFC_UNSUPPORTED;
    png_structp p = png_create_read_struct(PNG_LIBPNG_VER_STRING, NULL, NULL, NULL);
    png_infop info = p ? png_create_info_struct(p) : NULL;
    uint8_t *out = NULL;
    if (!p || !info) return 6;
    if (setjmp(png_jmpbuf(p))) {
        png_destroy_read_struct(&p, &info, NULL);
        free(out);
        return 6;
    }
    rd_t src = {job->in, job->in_len, 0};
    png_set_read_fn(p, &src, rd_fn);
    png_read_info(p, info);
    png_uint_32 w = png_get_image_width(p, info), h = png_get_image_height(p, info);
    png_set_expand(p);
    png_set_strip_16(p);
    png_set_gray_to_rgb(p);
    if (!(png_get_color_type(p, info) & PNG_COLOR_MASK_ALPHA)) png_set_add_alpha(p, 0xff, PNG_FILLER_AFTER);
    png_read_update_info(p, info);
    size_t row = png_get_rowbytes(p, info);
    out = malloc(row * h);
    png_bytep *rows = malloc(sizeof(png_bytep) * h);
    for (png_uint_32 y = 0; y < h; y++) rows[y] = out + row * y;
    png_read_image(p, rows);
    png_read_end(p, NULL);
    free(rows);
    png_destroy_read_struct(&p, &info, NULL);
    res->out = out;
    res->out_len = row * h;
    res->w = (int)w;
    res->h = (int)h;
    res->threads_used = 1;
    return 0;
}

static int encode_libpng(const job_t *job, result_t *res, int level) {
    int w = job->in_w, h = job->in_h;
    png_structp p = png_create_write_struct(PNG_LIBPNG_VER_STRING, NULL, NULL, NULL);
    png_infop info = p ? png_create_info_struct(p) : NULL;
    if (!p || !info) return 6;
    wr_t dst = {0};
    dst.cap = (size_t)w * h * 4 + 4096;
    dst.p = malloc(dst.cap);
    if (setjmp(png_jmpbuf(p))) {
        png_destroy_write_struct(&p, &info);
        free(dst.p);
        return 6;
    }
    png_set_write_fn(p, &dst, wr_fn, flush_fn);
    png_set_compression_level(p, level);
    png_set_IHDR(p, info, w, h, 8, PNG_COLOR_TYPE_RGBA, PNG_INTERLACE_NONE,
                 PNG_COMPRESSION_TYPE_DEFAULT, PNG_FILTER_TYPE_DEFAULT);
    png_write_info(p, info);
    png_bytep *rows = malloc(sizeof(png_bytep) * h);
    for (int y = 0; y < h; y++) rows[y] = (png_bytep)job->in + (size_t)w * 4 * y;
    png_write_image(p, rows);
    png_write_end(p, NULL);
    free(rows);
    png_destroy_write_struct(&p, &info);
    res->out = dst.p;
    res->out_len = dst.n;
    res->w = w;
    res->h = h;
    res->threads_used = 1;
    return 0;
}

static int encode_libpng_z6(const job_t *job, result_t *res) { return encode_libpng(job, res, 6); }
static int encode_libpng_z1(const job_t *job, result_t *res) { return encode_libpng(job, res, 1); }

static int decode_libspng(const job_t *job, result_t *res) {
    if (!is_png(job->in, job->in_len)) return REFC_UNSUPPORTED;
    spng_ctx *ctx = spng_ctx_new(0);
    if (!ctx) return 6;
    int rc = 6;
    uint8_t *out = NULL;
    struct spng_ihdr ih;
    size_t sz = 0;
    if (spng_set_png_buffer(ctx, job->in, job->in_len)) goto done;
    if (spng_get_ihdr(ctx, &ih)) goto done;
    if (spng_decoded_image_size(ctx, SPNG_FMT_RGBA8, &sz)) goto done;
    out = malloc(sz);
    if (!out) goto done;
    if (spng_decode_image(ctx, out, sz, SPNG_FMT_RGBA8, 0)) goto done;
    res->out = out;
    res->out_len = sz;
    res->w = (int)ih.width;
    res->h = (int)ih.height;
    res->threads_used = 1;
    out = NULL;
    rc = 0;
done:
    free(out);
    spng_ctx_free(ctx);
    return rc;
}

static int encode_libspng(const job_t *job, result_t *res) {
    int w = job->in_w, h = job->in_h;
    spng_ctx *ctx = spng_ctx_new(SPNG_CTX_ENCODER);
    if (!ctx) return 6;
    int rc = 6;
    struct spng_ihdr ih = {0};
    ih.width = w;
    ih.height = h;
    ih.bit_depth = 8;
    ih.color_type = SPNG_COLOR_TYPE_TRUECOLOR_ALPHA;
    ih.compression_method = 0;
    ih.filter_method = 0;
    ih.interlace_method = 0;
    if (spng_set_option(ctx, SPNG_IMG_COMPRESSION_LEVEL, 6)) goto done;
    if (spng_set_option(ctx, SPNG_ENCODE_TO_BUFFER, 1)) goto done;
    if (spng_set_ihdr(ctx, &ih)) goto done;
    size_t sz = 0;
    int err = spng_encode_image(ctx, job->in, (size_t)w * h * 4, SPNG_FMT_PNG, SPNG_ENCODE_FINALIZE);
    if (err) {
        fprintf(stderr, "spng: %s\n", spng_strerror(err));
        goto done;
    }
    void *buf = spng_get_png_buffer(ctx, &sz, &err);
    if (!buf || err) goto done;
    res->out = buf;
    res->out_len = sz;
    res->w = w;
    res->h = h;
    res->threads_used = 1;
    rc = 0;
done:
    spng_ctx_free(ctx);
    return rc;
}

int refc_fpng_encode(const uint8_t *rgba, int w, int h, uint8_t **out, size_t *out_len);

static int encode_fpng(const job_t *job, result_t *res) {
    uint8_t *out = NULL;
    size_t len = 0;
    int rc = refc_fpng_encode(job->in, job->in_w, job->in_h, &out, &len);
    if (rc) return rc;
    res->out = out;
    res->out_len = len;
    res->w = job->in_w;
    res->h = job->in_h;
    res->threads_used = 1;
    return 0;
}

static const entry_t entries[] = {
    {"libpng", "decode", "png", LIBPNG_VER, decode_libpng},
    {"libpng", "encode", "png", LIBPNG_VER, encode_libpng_z6},
    {"libpng-z1", "encode", "png", LIBPNG_VER, encode_libpng_z1},
    {"libspng", "decode", "png", SPNG_VER, decode_libspng},
    {"libspng", "encode", "png", SPNG_VER, encode_libspng},
    {"fpng", "encode", "png", "main-2026-12-24", encode_fpng},
};

const entry_t *png_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
