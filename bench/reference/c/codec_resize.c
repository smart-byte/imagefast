/* Resizers on straight RGBA8.
 *  refc-scalar: own separable resampler (box, bilinear, bicubic=Keys a=-0.5, lanczos3),
 *               float accumulation, single thread. Reference for filter results.
 *  vimage:      Apple Accelerate vImageScale_ARGB8888 with kvImageHighQualityResampling.
 *               vImage picks its own kernel, so the --filter flag is ignored (filter tag "fixed").
 */
#include <Accelerate/Accelerate.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "refc.h"

#define SCALAR_VER "1.0"
#define VIMAGE_VER "macOS-27.3-Accelerate"

typedef double (*kern_fn)(double x);

static double k_box(double x) { return fabs(x) <= 0.5 ? 1.0 : 0.0; }
static double k_bilinear(double x) { x = fabs(x); return x < 1.0 ? 1.0 - x : 0.0; }
static double k_bicubic(double x) {
    const double a = -0.5;
    x = fabs(x);
    if (x < 1.0) return ((a + 2) * x - (a + 3)) * x * x + 1;
    if (x < 2.0) return (((x - 5) * x + 8) * x - 4) * a;
    return 0.0;
}
static double sinc(double x) {
    if (x == 0.0) return 1.0;
    x *= M_PI;
    return sin(x) / x;
}
static double k_lanczos3(double x) {
    x = fabs(x);
    return x < 3.0 ? sinc(x) * sinc(x / 3.0) : 0.0;
}

typedef struct {
    int first, count;      /* taps start at src index `first` */
    float *w;              /* count weights */
} taps_t;

/* Support scales with the downscale ratio so that downscaling is an area-correct filter. */
static taps_t *make_taps(int src, int dst, const char *filter) {
    kern_fn k;
    double base;
    if (!strcmp(filter, "box")) { k = k_box; base = 0.5; }
    else if (!strcmp(filter, "bilinear")) { k = k_bilinear; base = 1.0; }
    else if (!strcmp(filter, "lanczos3")) { k = k_lanczos3; base = 3.0; }
    else { k = k_bicubic; base = 2.0; }
    double scale = (double)src / dst;
    double fscale = scale < 1.0 ? 1.0 : scale;
    double support = base * fscale;
    taps_t *t = malloc(sizeof(taps_t) * dst);
    int maxc = (int)ceil(support * 2.0) + 2;
    for (int o = 0; o < dst; o++) {
        double center = (o + 0.5) * scale;
        int first = (int)floor(center - support + 0.5);
        if (first < 0) first = 0;
        int last = (int)floor(center + support + 0.5);
        if (last > src - 1) last = src - 1;
        int count = last - first + 1;
        if (count > maxc) count = maxc;
        t[o].first = first;
        t[o].count = count;
        t[o].w = malloc(sizeof(float) * count);
        double sum = 0;
        for (int i = 0; i < count; i++) {
            double x = ((first + i) + 0.5 - center) / fscale;
            double v = k(x);
            t[o].w[i] = (float)v;
            sum += v;
        }
        for (int i = 0; i < count; i++) t[o].w[i] = sum != 0 ? (float)(t[o].w[i] / sum) : 0.0f;
    }
    return t;
}

static void free_taps(taps_t *t, int dst) {
    for (int i = 0; i < dst; i++) free(t[i].w);
    free(t);
}

static int resize_scalar(const job_t *job, result_t *res) {
    int sw = job->in_w, sh = job->in_h, dw = job->tw, dh = job->th;
    if (dw < 1 || dh < 1) return 6;
    taps_t *tx = make_taps(sw, dw, job->filter);
    taps_t *ty = make_taps(sh, dh, job->filter);
    /* Horizontal pass into float rows of dw*4, then vertical. */
    float *mid = malloc(sizeof(float) * (size_t)dw * 4 * sh);
    const uint8_t *src = job->in;
    for (int y = 0; y < sh; y++) {
        const uint8_t *row = src + (size_t)y * sw * 4;
        float *o = mid + (size_t)y * dw * 4;
        for (int x = 0; x < dw; x++) {
            const taps_t *t = &tx[x];
            float r = 0, g = 0, b = 0, a = 0;
            for (int i = 0; i < t->count; i++) {
                const uint8_t *p = row + (size_t)(t->first + i) * 4;
                float w = t->w[i];
                r += w * p[0];
                g += w * p[1];
                b += w * p[2];
                a += w * p[3];
            }
            o[4 * x] = r;
            o[4 * x + 1] = g;
            o[4 * x + 2] = b;
            o[4 * x + 3] = a;
        }
    }
    uint8_t *out = malloc((size_t)dw * dh * 4);
    float *acc = malloc(sizeof(float) * (size_t)dw * 4);
    for (int y = 0; y < dh; y++) {
        const taps_t *t = &ty[y];
        memset(acc, 0, sizeof(float) * (size_t)dw * 4);
        for (int i = 0; i < t->count; i++) {
            const float *m = mid + (size_t)(t->first + i) * dw * 4;
            float w = t->w[i];
            for (int k = 0; k < dw * 4; k++) acc[k] += w * m[k];
        }
        uint8_t *o = out + (size_t)y * dw * 4;
        for (int k = 0; k < dw * 4; k++) {
            float v = acc[k] + 0.5f;
            o[k] = (uint8_t)(v <= 0 ? 0 : v >= 255 ? 255 : (int)v);
        }
    }
    free(acc);
    free(mid);
    free_taps(tx, dw);
    free_taps(ty, dh);
    res->out = out;
    res->out_len = (size_t)dw * dh * 4;
    res->w = dw;
    res->h = dh;
    res->threads_used = 1;
    return 0;
}

static int resize_vimage(const job_t *job, result_t *res) {
    int sw = job->in_w, sh = job->in_h, dw = job->tw, dh = job->th;
    uint8_t *out = malloc((size_t)dw * dh * 4);
    if (!out) return 6;
    vImage_Buffer s = {(void *)job->in, (vImagePixelCount)sh, (vImagePixelCount)sw, (size_t)sw * 4};
    vImage_Buffer d = {out, (vImagePixelCount)dh, (vImagePixelCount)dw, (size_t)dw * 4};
    vImage_Error e = vImageScale_ARGB8888(&s, &d, NULL, kvImageHighQualityResampling);
    if (e != kvImageNoError) {
        free(out);
        return 6;
    }
    res->out = out;
    res->out_len = (size_t)dw * dh * 4;
    res->w = dw;
    res->h = dh;
    res->threads_used = 1;
    return 0;
}

static const entry_t entries[] = {
    {"refc-scalar", "resize", NULL, SCALAR_VER, resize_scalar},
    {"vimage", "resize", NULL, VIMAGE_VER, resize_vimage},
};

const entry_t *resize_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
