/* best-c thumb: the fastest real C/C++ composition in this tool, built from the registered
 * entries so the measured parts are the same functions the other ops use:
 *   decode   libjpeg-turbo scaled decode (DCT 1/2, 1/4, 1/8) for JPEG, libwebp scaled decode
 *            for WebP, libspng for PNG (no scaled path there);
 *   resize   vImage (Accelerate) to the requested width, aspect kept;
 *   encode   libjpeg-turbo (JPEG, q85), libwebp lossy method 4 (WebP, q80) or libspng (PNG).
 * Other inputs return REFC_UNSUPPORTED. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "refc.h"

#define BEST_VER "composed"

static const entry_t *find(const entry_t *t, size_t n, const char *lib, const char *op, const char *fmt) {
    for (size_t i = 0; i < n; i++) {
        if (strcmp(t[i].lib, lib) || strcmp(t[i].op, op)) continue;
        if (fmt && (!t[i].fmt || strcmp(t[i].fmt, fmt))) continue;
        return &t[i];
    }
    return NULL;
}

static const entry_t *lookup(const char *lib, const char *op, const char *fmt) {
    size_t n;
    const entry_t *t;
    if ((t = find(jpeg_entries(&n), n, lib, op, fmt))) return t;
    if ((t = find(png_entries(&n), n, lib, op, fmt))) return t;
    if ((t = find(webp_entries(&n), n, lib, op, fmt))) return t;
    if ((t = find(resize_entries(&n), n, lib, op, fmt))) return t;
    return NULL;
}

static int thumb_best(const job_t *job, result_t *res) {
    const char *dec_lib = NULL;
    const uint8_t *p = job->in;
    if (job->in_len > 3 && p[0] == 0xFF && p[1] == 0xD8) dec_lib = "libjpeg-turbo";
    else if (job->in_len > 12 && !memcmp(p, "RIFF", 4) && !memcmp(p + 8, "WEBP", 4)) dec_lib = "libwebp";
    else if (job->in_len > 8 && !memcmp(p, "\x89PNG\r\n\x1a\n", 8)) dec_lib = "libspng";
    if (!dec_lib) return REFC_UNSUPPORTED;

    const char *enc_lib, *enc_fmt;
    int quality = job->quality;
    if (!strcmp(job->to, "jpeg")) { enc_lib = "libjpeg-turbo"; enc_fmt = "jpeg"; if (quality < 0) quality = 85; }
    else if (!strcmp(job->to, "webp")) { enc_lib = "libwebp"; enc_fmt = "webp"; if (quality < 0) quality = 80; }
    else if (!strcmp(job->to, "png")) { enc_lib = "libspng"; enc_fmt = "png"; }
    else return REFC_UNSUPPORTED;

    const entry_t *d = lookup(dec_lib, "decode", NULL);
    const entry_t *r = lookup("vimage", "resize", NULL);
    const entry_t *e = lookup(enc_lib, "encode", enc_fmt);
    if (!d || !r || !e) return 6;

    job_t dj = *job;
    dj.op = "decode";
    dj.want = job->width;
    result_t dr = {0};
    int rc = d->fn(&dj, &dr);
    if (rc) return rc;

    int sw = dr.w, sh = dr.h;
    int tw = job->width;
    int th = (int)((long long)sh * tw / sw);
    if (th < 1) th = 1;
    if (tw >= sw && th >= sh) {
        /* Already at or below the target: encode as-is. */
        tw = sw;
        th = sh;
    }
    result_t rr = {0};
    job_t rj = *job;
    rj.op = "resize";
    rj.in = dr.out;
    rj.in_len = (size_t)sw * sh * 4;
    rj.in_w = sw;
    rj.in_h = sh;
    rj.tw = tw;
    rj.th = th;
    if (tw == sw && th == sh) {
        rr = dr;
        dr.out = NULL;
    } else {
        rc = r->fn(&rj, &rr);
        free(dr.out);
        dr.out = NULL;
        if (rc) return rc;
    }

    job_t ej = *job;
    ej.op = "encode";
    ej.fmt = enc_fmt;
    ej.in = rr.out;
    ej.in_len = rr.w * rr.h * 4;
    ej.in_w = rr.w;
    ej.in_h = rr.h;
    ej.quality = quality;
    rc = e->fn(&ej, res);
    free(rr.out);
    if (rc) return rc;
    res->threads_used = 1;
    return 0;
}

static const entry_t entries[] = {
    {"best-c", "thumb", "jpeg", BEST_VER, thumb_best},
    {"best-c", "thumb", "webp", BEST_VER, thumb_best},
    {"best-c", "thumb", "png", BEST_VER, thumb_best},
};

const entry_t *best_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
