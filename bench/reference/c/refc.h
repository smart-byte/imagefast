/* Shared contract for the reference tools. Each codec module fills a table of
 * entries; main.c owns argument parsing, timing, hashing and the JSON line. */
#ifndef REFC_H
#define REFC_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    const char *op;          /* decode | encode | resize | thumb */
    const char *file;        /* input path shown in the JSON (file or .rgba) */
    const uint8_t *in;       /* input bytes, read before timing */
    size_t in_len;
    int in_w, in_h;          /* raw RGBA input dimensions (encode/resize) */
    const char *fmt;         /* encode target format */
    const char *filter;      /* resize filter: box|bilinear|bicubic|lanczos3 */
    const char *to;          /* thumb target: jpeg|webp|png */
    int want;                /* --want N, 0 when absent */
    int threads;             /* requested; 0 = library's best */
    int quality;             /* -1 = library/command default */
    int tw, th;              /* resize target */
    int width;               /* thumb target width */
} job_t;

typedef struct {
    uint8_t *out;            /* malloc'ed; harness frees it */
    size_t out_len;
    int w, h;                /* output dimensions for decode/resize/thumb-as-rgba */
    int threads_used;        /* effective thread count for the JSON line */
} result_t;

/* Returns 0 on success, REFC_UNSUPPORTED when the input is not this lib's
 * format, anything else on failure. */
typedef int (*run_fn)(const job_t *job, result_t *res);

typedef struct {
    const char *lib;
    const char *op;
    const char *fmt;         /* listed format; NULL for resize (rgba) */
    const char *version;
    run_fn fn;
} entry_t;

#define REFC_UNSUPPORTED 2

/* Each module returns its table and sets *n. */
const entry_t *jpeg_entries(size_t *n);
const entry_t *png_entries(size_t *n);
const entry_t *wuffs_entries(size_t *n);
const entry_t *webp_entries(size_t *n);
const entry_t *raw_entries(size_t *n);
const entry_t *tiff_gif_entries(size_t *n);
const entry_t *resize_entries(size_t *n);
const entry_t *imageio_entries(size_t *n);
const entry_t *coreimage_entries(size_t *n);
const entry_t *best_entries(size_t *n);
const entry_t *jxl_entries(size_t *n);
const entry_t *avif_heif_entries(size_t *n);
const entry_t *single_entries(size_t *n);

/* Shared helpers (io.c). */
/* Decode any JPEG to RGBA8 (libjpeg-turbo); used by LibRaw preview. */
int refc_jpeg_decode_bytes(const uint8_t *in, size_t in_len, int want, result_t *res);
int refc_read_file(const char *path, uint8_t **buf, size_t *len);
int refc_write_file(const char *path, const void *buf, size_t len);

#ifdef __cplusplus
}
#endif

#endif
