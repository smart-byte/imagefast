/* Wuffs v0.4 single-file release (PNG, JPEG, GIF, BMP). Decode only. Output is straight RGBA8
 * (WUFFS_BASE__PIXEL_FORMAT__RGBA_NONPREMUL). Of a GIF it is the first frame on a transparent canvas. */
#define WUFFS_IMPLEMENTATION
#define WUFFS_CONFIG__STATIC_FUNCTIONS
#include "wuffs-v0.4.c"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "refc.h"

#define WUFFS_VER "0.4.0"

typedef enum { K_PNG, K_JPEG, K_GIF, K_BMP, K_NONE } kind_t;

static kind_t sniff(const uint8_t *p, size_t n) {
    if (n >= 8 && !memcmp(p, "\x89PNG\r\n\x1a\n", 8)) return K_PNG;
    if (n >= 3 && p[0] == 0xFF && p[1] == 0xD8 && p[2] == 0xFF) return K_JPEG;
    if (n >= 6 && (!memcmp(p, "GIF87a", 6) || !memcmp(p, "GIF89a", 6))) return K_GIF;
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
        wuffs_gif__decoder gif;
        wuffs_bmp__decoder bmp;
    } dec;
    /* Wuffs' own option for speed: tables are not cleared before they are filled. */
    const uint32_t init = WUFFS_INITIALIZE__LEAVE_INTERNAL_BUFFERS_UNINITIALIZED;

    wuffs_base__status st;
    wuffs_base__range_ii_u64 wr;
    wuffs_base__frame_config fc;
    switch (k) {
    case K_PNG:
        st = wuffs_png__decoder__initialize(&dec.png, sizeof dec.png, WUFFS_VERSION, init);
        if (!st.repr) st = wuffs_png__decoder__decode_image_config(&dec.png, &ic, &src);
        break;
    case K_JPEG:
        st = wuffs_jpeg__decoder__initialize(&dec.jpeg, sizeof dec.jpeg, WUFFS_VERSION, init);
        if (!st.repr) st = wuffs_jpeg__decoder__decode_image_config(&dec.jpeg, &ic, &src);
        break;
    case K_GIF: {
        st = wuffs_gif__decoder__initialize(&dec.gif, sizeof dec.gif, WUFFS_VERSION, init);
        /* As giflib has it: a frame that sticks out of the canvas is cut off, unless the file gives the canvas no size, and
         * pixels beyond the frame are ignored. By default the canvas grows, and too many pixels are an error. */
        int sized = job->in_len >= 10 && (job->in[6] | job->in[7]) && (job->in[8] | job->in[9]);
        if (!st.repr) st = wuffs_gif__decoder__set_quirk(&dec.gif, WUFFS_GIF__QUIRK_IMAGE_BOUNDS_ARE_STRICT, sized);
        if (!st.repr) st = wuffs_gif__decoder__set_quirk(&dec.gif, WUFFS_GIF__QUIRK_IGNORE_TOO_MUCH_PIXEL_DATA, 1);
        if (!st.repr) st = wuffs_gif__decoder__decode_image_config(&dec.gif, &ic, &src);
        if (!st.repr) st = wuffs_gif__decoder__decode_frame_config(&dec.gif, &fc, &src);
        break;
    }
    default:
        st = wuffs_bmp__decoder__initialize(&dec.bmp, sizeof dec.bmp, WUFFS_VERSION, init);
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
    /* Of a GIF only the frame's rectangle is written. */
    wuffs_base__rect_ie_u32 canvas = wuffs_base__pixel_config__bounds(&ic.pixcfg);
    int whole = k != K_GIF || wuffs_base__rect_ie_u32__equals(&canvas, wuffs_base__frame_config__bounds(&fc));
    uint8_t *out = whole ? malloc(pix_len ? pix_len : 1) : calloc(pix_len ? pix_len : 1, 1);
    if (!out) return 6;
    wuffs_base__pixel_buffer pb;
    wuffs_base__pixel_buffer__set_from_slice(&pb, &pc, wuffs_base__make_slice_u8(out, pix_len));

    /* decode_frame goes on where the config ended. first_frame_io_position is for restart_frame: in a GIF it lies before the
     * frame's rectangle, which has been read by now. */
    switch (k) {
    case K_PNG:
        wr = wuffs_png__decoder__workbuf_len(&dec.png);
        break;
    case K_JPEG:
        wr = wuffs_jpeg__decoder__workbuf_len(&dec.jpeg);
        break;
    case K_GIF:
        wr = wuffs_gif__decoder__workbuf_len(&dec.gif);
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
    case K_GIF:
        st = wuffs_gif__decoder__decode_frame(&dec.gif, &pb, &src, WUFFS_BASE__PIXEL_BLEND__SRC, wbuf, NULL);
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
    {"wuffs", "decode", "gif", WUFFS_VER, decode_wuffs},
    {"wuffs", "decode", "bmp", WUFFS_VER, decode_wuffs},
};

const entry_t *wuffs_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
