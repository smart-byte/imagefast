/* Libraries that are one header each: stb_image (GIF, PSD, BMP) and the reference code of QOI. */
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_GIF
#define STBI_ONLY_PSD
#define STBI_ONLY_BMP
#include "stb_image.h"
#define QOI_IMPLEMENTATION
#define QOI_NO_STDIO
#include "qoi.h"

#include "refc.h"

/* Both leave the pixels in memory from malloc, as the harness wants them. */
static int done(result_t *res, void *out, int w, int h) {
    if (!out) return 6;
    *res = (result_t){.out = out, .out_len = (size_t)w * h * 4, .w = w, .h = h, .threads_used = 1};
    return 0;
}

static int decode_stb(const job_t *job, result_t *res) {
    int w = 0, h = 0, channels;
    return done(res, stbi_load_from_memory(job->in, (int)job->in_len, &w, &h, &channels, 4), w, h);
}

static int decode_qoi(const job_t *job, result_t *res) {
    qoi_desc desc = {0};
    void *out = qoi_decode(job->in, (int)job->in_len, &desc, 4);
    return done(res, out, (int)desc.width, (int)desc.height);
}

static const entry_t entries[] = {
    {"stb_image", "decode", "gif", "2.34", decode_stb},
    {"stb_image", "decode", "psd", "2.34", decode_stb},
    {"stb_image", "decode", "bmp", "2.34", decode_stb},
    {"qoi.h", "decode", "qoi", "1.0", decode_qoi},
};

const entry_t *single_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
