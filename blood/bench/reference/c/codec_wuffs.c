/* Wuffs v0.4 single-file release (PNG, JPEG, BMP). Decode only. GIF is left out: its
 * first-frame decode reports "not enough data" on giflib-written files (unresolved).
 * Output is straight RGBA8 (WUFFS_BASE__PIXEL_FORMAT__RGBA_NONPREMUL). */
#define WUFFS_IMPLEMENTATION
#define WUFFS_CONFIG__STATIC_FUNCTIONS
#include "wuffs-v0.4.c"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "refc.h"

#define WUFFS_VER "0.4.0"

typedef enum { K_PNG, K_JPEG, K_BMP, K_NONE } kind_t;

static kind_t sniff(const uint8_t *p, size_t n) {
    if (n >= 8 && !memcmp(p, "\x89PNG\r\n\x1a\n", 8)) return K_PNG;
    if (n >= 3 && p[0] == 0xFF && p[1] == 0xD8 && p[2] == 0xFF) return K_JPEG;
    if (n >= 2 && p[0] == 'B' && p[1] == 'M') return K_BMP;
    return K_NONE;
}

/* Generic decode of one frame of any supported Wuffs format. */
static int decode_wuffs(const job_t *job, result_t *res) {
    kind_t k = sniff(job->in, job->in_len);
    if (k == K_NONE) return REFC_UNSUPPORTED;

    wuffs_base__image_config ic;
    memset(&ic, 0, sizeof ic);
    wuffs_base__io_buffer src = wuffs_base__make_io_buffer(
        wuffs_base__make_slice_u8((uint8_t *)job->in, job->in_len),
        wuffs_base__make_io_buffer_meta(job->in_len, 0, 0, true));
    src.meta.ri = 0;

    /* Each codec has its own struct; dispatch through a small union. */
    union {
        wuffs_png__decoder png;
        wuffs_jpeg__decoder jpeg;
        wuffs_bmp__decoder bmp;
    } dec;
    memset(&dec, 0, sizeof dec);

    wuffs_base__status st;
    wuffs_base__range_ii_u64 wr;
    size_t sizeof_self;
    switch (k) {
    case K_PNG:
        sizeof_self = sizeof dec.png;
        st = wuffs_png__decoder__initialize(&dec.png, sizeof_self, WUFFS_VERSION, 0);
        if (!st.repr) st = wuffs_png__decoder__decode_image_config(&dec.png, &ic, &src);
        break;
    case K_JPEG:
        sizeof_self = sizeof dec.jpeg;
        st = wuffs_jpeg__decoder__initialize(&dec.jpeg, sizeof_self, WUFFS_VERSION, 0);
        if (!st.repr) st = wuffs_jpeg__decoder__decode_image_config(&dec.jpeg, &ic, &src);
        break;
    default:
        sizeof_self = sizeof dec.bmp;
        st = wuffs_bmp__decoder__initialize(&dec.bmp, sizeof_self, WUFFS_VERSION, 0);
        if (!st.repr) st = wuffs_bmp__decoder__decode_image_config(&dec.bmp, &ic, &src);
        break;
    }
    if (st.repr) {
        fprintf(stderr, "wuffs: image config: %s\n", wuffs_base__status__message(&st));
        return 6;
    }

    uint32_t w = wuffs_base__pixel_config__width(&ic.pixcfg);
    uint32_t h = wuffs_base__pixel_config__height(&ic.pixcfg);
    wuffs_base__pixel_config pc;
    wuffs_base__pixel_config__set(&pc, WUFFS_BASE__PIXEL_FORMAT__RGBA_NONPREMUL,
                                  WUFFS_BASE__PIXEL_SUBSAMPLING__NONE, w, h);
    size_t pix_len = (size_t)w * h * 4;
    uint8_t *out = malloc(pix_len ? pix_len : 1);
    if (!out) return 6;
    wuffs_base__pixel_buffer pb;
    wuffs_base__pixel_buffer__set_from_slice(&pb, &pc, wuffs_base__make_slice_u8(out, pix_len));

    src.meta.ri = wuffs_base__image_config__first_frame_io_position(&ic);
    switch (k) {
    case K_PNG:
        wr = wuffs_png__decoder__workbuf_len(&dec.png);
        break;
    case K_JPEG:
        wr = wuffs_jpeg__decoder__workbuf_len(&dec.jpeg);
        break;
    default:
        wr = wuffs_bmp__decoder__workbuf_len(&dec.bmp);
        break;
    }
    size_t wlen = (size_t)wr.max_incl;
    uint8_t *work = malloc(wlen ? wlen : 1);
    wuffs_base__slice_u8 wbuf = wuffs_base__make_slice_u8(work, wlen);
    switch (k) {
    case K_PNG:
        st = wuffs_png__decoder__decode_frame(&dec.png, &pb, &src, WUFFS_BASE__PIXEL_BLEND__SRC, wbuf, NULL);
        break;
    case K_JPEG:
        st = wuffs_jpeg__decoder__decode_frame(&dec.jpeg, &pb, &src, WUFFS_BASE__PIXEL_BLEND__SRC, wbuf, NULL);
        break;
    default:
        st = wuffs_bmp__decoder__decode_frame(&dec.bmp, &pb, &src, WUFFS_BASE__PIXEL_BLEND__SRC, wbuf, NULL);
        break;
    }
    free(work);
    if (st.repr) {
        fprintf(stderr, "wuffs: frame decode: %s\n", wuffs_base__status__message(&st));
        free(out);
        return 6;
    }
    res->out = out;
    res->out_len = pix_len;
    res->w = (int)w;
    res->h = (int)h;
    res->threads_used = 1;
    return 0;
}

static const entry_t entries[] = {
    {"wuffs", "decode", "png", WUFFS_VER, decode_wuffs},
    {"wuffs", "decode", "jpeg", WUFFS_VER, decode_wuffs},
    {"wuffs", "decode", "bmp", WUFFS_VER, decode_wuffs},
};

const entry_t *wuffs_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
