/* libjpeg-turbo 3.2.1. Decode and scaled decode use the libjpeg API
 * (TurboJPEG 3 exposes no scaling setter). Base encode uses TurboJPEG 3 tjCompress2
 * with standard Huffman tables; -opt and -prog use libjpeg with optimized and
 * progressive coding, which TurboJPEG does not expose. */
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <jpeglib.h>
#include <turbojpeg.h>

#include "refc.h"

#define VER "3.2.1"

typedef struct {
    struct jpeg_error_mgr pub;
    jmp_buf jb;
} jerr_t;

static void on_error(j_common_ptr c) {
    jerr_t *e = (jerr_t *)c->err;
    longjmp(e->jb, 1);
}

static void silence(j_common_ptr c, int lvl) { (void)c; (void)lvl; }

static int is_jpeg(const uint8_t *p, size_t n) { return n > 3 && p[0] == 0xFF && p[1] == 0xD8 && p[2] == 0xFF; }

/* Smallest DCT denominator (1,2,4,8) whose longest edge stays >= want. */
static unsigned pick_denom(unsigned w, unsigned h, int want) {
    if (want <= 0) return 1;
    for (unsigned d = 8; d >= 2; d /= 2) {
        unsigned sw = (w + d - 1) / d, sh = (h + d - 1) / d;
        unsigned longest = sw > sh ? sw : sh;
        if ((int)longest >= want) return d;
    }
    return 1;
}

int refc_jpeg_decode_bytes(const uint8_t *in, size_t in_len, int want, result_t *res) {
    if (!is_jpeg(in, in_len)) return REFC_UNSUPPORTED;
    struct jpeg_decompress_struct c;
    jerr_t je;
    c.err = jpeg_std_error(&je.pub);
    je.pub.error_exit = on_error;
    je.pub.emit_message = silence;
    uint8_t *out = NULL;
    if (setjmp(je.jb)) {
        jpeg_destroy_decompress(&c);
        free(out);
        return 6;
    }
    jpeg_create_decompress(&c);
    jpeg_mem_src(&c, in, in_len);
    jpeg_read_header(&c, TRUE);
    unsigned d = pick_denom(c.image_width, c.image_height, want);
    c.scale_num = 1;
    c.scale_denom = d;
    c.out_color_space = JCS_EXT_RGBA;
    c.dct_method = JDCT_ISLOW;
    jpeg_start_decompress(&c);
    size_t row = (size_t)c.output_width * 4;
    out = malloc(row * c.output_height);
    if (!out) { jpeg_destroy_decompress(&c); return 6; }
    while (c.output_scanline < c.output_height) {
        JSAMPROW rp = out + row * c.output_scanline;
        jpeg_read_scanlines(&c, &rp, 1);
    }
    jpeg_finish_decompress(&c);
    res->w = (int)c.output_width;
    res->h = (int)c.output_height;
    res->out = out;
    res->out_len = row * c.output_height;
    res->threads_used = 1;
    jpeg_destroy_decompress(&c);
    return 0;
}

static int decode_jpeg(const job_t *job, result_t *res) {
    return refc_jpeg_decode_bytes(job->in, job->in_len, job->want, res);
}

static int quality_or(const job_t *job, int dflt) { return job->quality < 0 ? dflt : job->quality; }

static int encode_turbo(const job_t *job, result_t *res) {
    int w = job->in_w, h = job->in_h;
    tjhandle t = tjInitCompress();
    if (!t) return 6;
    size_t cap = tjBufSize(w, h, TJSAMP_420);
    unsigned char *dst = malloc(cap);
    unsigned long sz = cap;
    int rc = tjCompress2(t, job->in, w, 0, h, TJPF_RGBA, &dst, &sz, TJSAMP_420,
                         quality_or(job, 85), 0);
    tjDestroy(t);
    if (rc != 0) { free(dst); return 6; }
    res->out = dst;
    res->out_len = sz;
    res->w = w;
    res->h = h;
    res->threads_used = 1;
    return 0;
}

static int encode_jpeglib(const job_t *job, result_t *res, int optimize, int progressive) {
    int w = job->in_w, h = job->in_h;
    struct jpeg_compress_struct c;
    jerr_t je;
    c.err = jpeg_std_error(&je.pub);
    je.pub.error_exit = on_error;
    je.pub.emit_message = silence;
    unsigned char *dst = NULL;
    unsigned long sz = 0;
    if (setjmp(je.jb)) {
        jpeg_destroy_compress(&c);
        free(dst);
        return 6;
    }
    jpeg_create_compress(&c);
    jpeg_mem_dest(&c, &dst, &sz);
    c.image_width = w;
    c.image_height = h;
    c.input_components = 4;
    c.in_color_space = JCS_EXT_RGBA;
    jpeg_set_defaults(&c);
    jpeg_set_quality(&c, quality_or(job, 85), TRUE);
    jpeg_set_colorspace(&c, JCS_YCbCr);
    c.comp_info[0].h_samp_factor = 2;
    c.comp_info[0].v_samp_factor = 2;
    c.optimize_coding = optimize;
    if (progressive) jpeg_simple_progression(&c);
    c.dct_method = JDCT_ISLOW;
    jpeg_start_compress(&c, TRUE);
    size_t row = (size_t)w * 4;
    while (c.next_scanline < c.image_height) {
        JSAMPROW rp = (JSAMPROW)(job->in + row * c.next_scanline);
        jpeg_write_scanlines(&c, &rp, 1);
    }
    jpeg_finish_compress(&c);
    jpeg_destroy_compress(&c);
    res->out = dst;
    res->out_len = sz;
    res->w = w;
    res->h = h;
    res->threads_used = 1;
    return 0;
}

static int encode_base(const job_t *job, result_t *res) { return encode_turbo(job, res); }
static int encode_opt(const job_t *job, result_t *res) { return encode_jpeglib(job, res, 1, 0); }
static int encode_prog(const job_t *job, result_t *res) { return encode_jpeglib(job, res, 1, 1); }

static const entry_t entries[] = {
    {"libjpeg-turbo", "decode", "jpeg", VER, decode_jpeg},
    {"libjpeg-turbo", "encode", "jpeg", VER, encode_base},
    {"libjpeg-turbo-opt", "decode", "jpeg", VER, decode_jpeg},
    {"libjpeg-turbo-opt", "encode", "jpeg", VER, encode_opt},
    {"libjpeg-turbo-prog", "decode", "jpeg", VER, decode_jpeg},
    {"libjpeg-turbo-prog", "encode", "jpeg", VER, encode_prog},
};

const entry_t *jpeg_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
