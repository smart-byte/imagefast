// LibRaw 0.22.1 (C++). Output keeps the sensor orientation (user_flip=0), as the
// protocol asks for no EXIF rotation. Ops: libraw-preview (the smallest embedded JPEG that is large enough for
// --want, decoded by libjpeg-turbo), libraw-half (half_size, camera WB, 8 bit sRGB), libraw-full (AHD,
// user_qual=3), libraw-full-linear (user_qual=0), libraw-unpack (raw_image u16 LE dump).
// The `refc` binary links LibRaw built with OpenMP; threads=1 sets omp_set_num_threads(1).
#include <cstdlib>
#include <cstring>

#ifndef REFC_LIBRAW_PLAIN
#include <omp.h>
#endif
#include <libraw/libraw.h>

#include "refc.h"

#define LR_VER "0.22.1"

static int set_threads(const job_t *job) {
#ifdef REFC_LIBRAW_PLAIN
    (void)job;
    return 1;
#else
    if (job->threads == 0) omp_set_num_threads(omp_get_num_procs());
    else omp_set_num_threads(job->threads);
    return omp_get_max_threads();
#endif
}

static int open_raw(LibRaw &lr, const job_t *job) {
    int rc = lr.open_buffer(const_cast<uint8_t *>(job->in), job->in_len);
    return rc == LIBRAW_SUCCESS ? 0 : 6;
}

static int process_to_rgba(LibRaw &lr, result_t *res) {
    int rc = lr.dcraw_process();
    if (rc != LIBRAW_SUCCESS) return 6;
    libraw_processed_image_t *img = lr.dcraw_make_mem_image(&rc);
    if (!img || rc != LIBRAW_SUCCESS) return 6;
    size_t n = (size_t)img->width * img->height;
    uint8_t *out = static_cast<uint8_t *>(malloc(n * 4));
    if (!out) { lr.dcraw_clear_mem(img); return 6; }
    if (img->colors == 3 && img->bits == 8) {
        const uint8_t *s = img->data;
        for (size_t i = 0; i < n; i++) {
            out[4 * i] = s[3 * i];
            out[4 * i + 1] = s[3 * i + 1];
            out[4 * i + 2] = s[3 * i + 2];
            out[4 * i + 3] = 255;
        }
    } else {
        lr.dcraw_clear_mem(img);
        free(out);
        return 6;
    }
    res->out = out;
    res->out_len = n * 4;
    res->w = img->width;
    res->h = img->height;
    lr.dcraw_clear_mem(img);
    return 0;
}

static int run_full(const job_t *job, result_t *res, int qual) {
    LibRaw lr;
    if (open_raw(lr, job)) return REFC_UNSUPPORTED;
    lr.imgdata.params.user_qual = qual;
    lr.imgdata.params.user_flip = 0;
    lr.imgdata.params.half_size = 0;
    lr.imgdata.params.use_camera_wb = 1;
    lr.imgdata.params.output_bps = 8;
    if (lr.unpack() != LIBRAW_SUCCESS) return 6;
    res->threads_used = set_threads(job);
    return process_to_rgba(lr, res);
}

static int run_half(const job_t *job, result_t *res) {
    LibRaw lr;
    if (open_raw(lr, job)) return REFC_UNSUPPORTED;
    lr.imgdata.params.half_size = 1;
    lr.imgdata.params.user_flip = 0;
    lr.imgdata.params.use_camera_wb = 1;
    lr.imgdata.params.output_bps = 8;
    if (lr.unpack() != LIBRAW_SUCCESS) return 6;
    res->threads_used = set_threads(job);
    return process_to_rgba(lr, res);
}

static int run_full_ahd(const job_t *job, result_t *res) { return run_full(job, res, 3); }
static int run_full_linear(const job_t *job, result_t *res) { return run_full(job, res, 0); }

static int run_preview(const job_t *job, result_t *res) {
    LibRaw lr;
    if (open_raw(lr, job)) return REFC_UNSUPPORTED;
    // The smallest that is large enough, or else the largest.
    int best = -1;
    unsigned best_edge = 0;
    const unsigned want = job->want > 0 ? (unsigned)job->want : ~0u;
    for (int i = 0; i < lr.imgdata.thumbs_list.thumbcount; i++) {
        const libraw_thumbnail_item_t &t = lr.imgdata.thumbs_list.thumblist[i];
        unsigned edge = t.twidth > t.theight ? t.twidth : t.theight;
        if (t.tformat != LIBRAW_INTERNAL_THUMBNAIL_JPEG || edge == 0) continue;
        if (best_edge >= want ? edge >= want && edge < best_edge : edge > best_edge) {
            best = i;
            best_edge = edge;
        }
    }
    if (best < 0) return 6;
    if (lr.unpack_thumb_ex(best) != LIBRAW_SUCCESS) return 6;
    const libraw_thumbnail_t &th = lr.imgdata.thumbnail;
    int rc = refc_jpeg_decode_bytes(reinterpret_cast<const uint8_t *>(th.thumb), th.tlength, job->want, res);
    if (rc == REFC_UNSUPPORTED) return 6;
    res->threads_used = 1;
    return rc;
}

static int run_unpack(const job_t *job, result_t *res) {
    LibRaw lr;
    res->threads_used = set_threads(job);
    if (open_raw(lr, job)) return REFC_UNSUPPORTED;
    if (lr.unpack() != LIBRAW_SUCCESS) return 6;
    libraw_data_t &d = lr.imgdata;
    if (!d.rawdata.raw_image) return 6;
    unsigned w = d.sizes.raw_width, h = d.sizes.raw_height;
    size_t n = (size_t)w * h * 2;
    uint8_t *out = static_cast<uint8_t *>(malloc(n));
    if (!out) return 6;
    for (unsigned y = 0; y < h; y++) {
        memcpy(out + (size_t)y * w * 2, d.rawdata.raw_image + (size_t)y * d.sizes.raw_pitch / 2, (size_t)w * 2);
    }
    res->out = out;
    res->out_len = n;
    res->w = (int)w;
    res->h = (int)h;
    return 0;
}

static const entry_t entries[] = {
    {"libraw-preview", "decode", "raw", LR_VER, run_preview},
    {"libraw-half", "decode", "raw", LR_VER, run_half},
    {"libraw-full", "decode", "raw", LR_VER, run_full_ahd},
    {"libraw-full-linear", "decode", "raw", LR_VER, run_full_linear},
    {"libraw-unpack", "decode", "raw", LR_VER, run_unpack},
};

extern "C" const entry_t *raw_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
