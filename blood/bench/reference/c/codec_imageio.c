/* Apple ImageIO (CGImageSource / CGImageDestination), macOS 27.3 arm64.
 * Decode: CGImageSourceCreateImageAtIndex, drawn into an RGBA8 bitmap in the image's own
 * colour space (no conversion to sRGB), unpremultiplied when the image has alpha.
 * EXIF orientation is not applied. --want uses kCGImageSourceCreateThumbnailFromImageAlways
 * with the requested max pixel size. JPEG, HEIC, AVIF, JXL, TIFF, PSD and camera RAW go
 * through Apple's decoders; several of them use hardware blocks (HEVC, JPEG, AV1 and RAW
 * engines), so these timings are not a software-only comparison. */
#include <ImageIO/ImageIO.h>
#include <CoreFoundation/CoreFoundation.h>
#include <CoreGraphics/CoreGraphics.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "refc.h"

#define IIO_VER "macOS-27.3"

static CFDataRef data_from(const uint8_t *p, size_t n) {
    return CFDataCreateWithBytesNoCopy(NULL, p, (CFIndex)n, kCFAllocatorNull);
}

/* Draw a CGImage into a new RGBA8 buffer (premultiplied bitmap, then unpremultiply). */
static int image_to_rgba(CGImageRef img, result_t *res) {
    size_t w = CGImageGetWidth(img), h = CGImageGetHeight(img);
    if (!w || !h) return 6;
    CGColorSpaceRef cs = CGImageGetColorSpace(img);
    int own = 0;
    if (!cs || CGColorSpaceGetModel(cs) != kCGColorSpaceModelRGB) {
        cs = CGColorSpaceCreateDeviceRGB();
        own = 1;
    }
    uint8_t *out = malloc(w * h * 4);
    if (!out) { if (own) CGColorSpaceRelease(cs); return 6; }
    CGContextRef ctx = CGBitmapContextCreate(out, w, h, 8, w * 4, cs,
                                             kCGBitmapByteOrderDefault | kCGImageAlphaPremultipliedLast);
    if (own) CGColorSpaceRelease(cs);
    if (!ctx) { free(out); return 6; }
    CGContextDrawImage(ctx, CGRectMake(0, 0, w, h), img);
    CGContextRelease(ctx);
    CGImageAlphaInfo ai = CGImageGetAlphaInfo(img);
    if (ai != kCGImageAlphaNone && ai != kCGImageAlphaNoneSkipLast && ai != kCGImageAlphaNoneSkipFirst) {
        size_t n = w * h;
        for (size_t i = 0; i < n; i++) {
            uint8_t *p = out + 4 * i;
            uint8_t a = p[3];
            if (a && a != 255) {
                for (int c = 0; c < 3; c++) {
                    unsigned v = (unsigned)p[c] * 255u / a;
                    p[c] = v > 255 ? 255 : (uint8_t)v;
                }
            }
        }
    }
    res->out = out;
    res->out_len = w * h * 4;
    res->w = (int)w;
    res->h = (int)h;
    res->threads_used = 1;
    return 0;
}

static int decode_imageio(const job_t *job, result_t *res) {
    CFDataRef data = data_from(job->in, job->in_len);
    CGImageSourceRef src = CGImageSourceCreateWithData(data, NULL);
    CFRelease(data);
    if (!src) return REFC_UNSUPPORTED;
    CGImageRef img = NULL;
    if (job->want > 0) {
        int max = job->want;
        CFNumberRef m = CFNumberCreate(NULL, kCFNumberIntType, &max);
        CFTypeRef keys[] = {kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceThumbnailMaxPixelSize};
        CFTypeRef vals[] = {kCFBooleanTrue, m};
        CFDictionaryRef opts = CFDictionaryCreate(NULL, keys, vals, 2, &kCFTypeDictionaryKeyCallBacks,
                                                  &kCFTypeDictionaryValueCallBacks);
        img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts);
        CFRelease(opts);
        CFRelease(m);
    } else {
        img = CGImageSourceCreateImageAtIndex(src, 0, NULL);
    }
    CFRelease(src);
    if (!img) return REFC_UNSUPPORTED;
    int rc = image_to_rgba(img, res);
    CGImageRelease(img);
    if (rc == 0 && job->in_len > 12 && !memcmp(job->in + 4, "ftyp", 4)) {
        /* Inside the sandbox the HEVC/AV1 hardware decoders are unavailable and ImageIO
         * returns a constant bitmap (white or transparent black) instead of failing.
         * Refuse any output where the sampled pixels are all identical. */
        size_t n = res->out_len / 4, step = n / 4096 + 1, seen = 0, same = 0;
        uint32_t first;
        memcpy(&first, res->out, 4);
        for (size_t i = 0; i < n; i += step, seen++) {
            uint32_t v;
            memcpy(&v, res->out + 4 * i, 4);
            if (v == first) same++;
        }
        if (seen && same == seen) {
            fprintf(stderr, "imageio: constant output for an HEIF/AVIF file (hardware decoder unavailable; run outside the sandbox)\n");
            free(res->out);
            res->out = NULL;
            return 9;
        }
    }
    return rc;
}

static CFStringRef uti_for(const char *fmt) {
    if (!strcmp(fmt, "png")) return CFSTR("public.png");
    if (!strcmp(fmt, "jpeg") || !strcmp(fmt, "jpg")) return CFSTR("public.jpeg");
    if (!strcmp(fmt, "heic")) return CFSTR("public.heic");
    if (!strcmp(fmt, "avif")) return CFSTR("public.avif");
    if (!strcmp(fmt, "tiff")) return CFSTR("public.tiff");
    return NULL;
}

static int write_cgimage(CGImageRef img, const char *fmt, int quality, result_t *res) {
    CFStringRef uti = uti_for(fmt);
    if (!uti) return REFC_UNSUPPORTED;
    CFMutableDataRef out = CFDataCreateMutable(NULL, 0);
    CGImageDestinationRef dst = CGImageDestinationCreateWithData(out, uti, 1, NULL);
    int rc = 6;
    if (dst) {
        CFDictionaryRef opts = NULL;
        CFNumberRef q = NULL;
        if (!strcmp(fmt, "jpeg") || !strcmp(fmt, "heic") || !strcmp(fmt, "avif")) {
            double quality_f = quality / 100.0;
            q = CFNumberCreate(NULL, kCFNumberDoubleType, &quality_f);
            CFStringRef k = kCGImageDestinationLossyCompressionQuality;
            opts = CFDictionaryCreate(NULL, (const void **)&k, (const void **)&q, 1,
                                      &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
        }
        CGImageDestinationAddImage(dst, img, opts);
        if (CGImageDestinationFinalize(dst)) {
            size_t n = (size_t)CFDataGetLength(out);
            uint8_t *buf = malloc(n);
            memcpy(buf, CFDataGetBytePtr(out), n);
            res->out = buf;
            res->out_len = n;
            res->w = (int)CGImageGetWidth(img);
            res->h = (int)CGImageGetHeight(img);
            res->threads_used = 1;
            rc = 0;
        }
        if (opts) CFRelease(opts);
        if (q) CFRelease(q);
        CFRelease(dst);
    }
    CFRelease(out);
    return rc;
}

static int thumb_imageio(const job_t *job, result_t *res) {
    CFDataRef data = data_from(job->in, job->in_len);
    CGImageSourceRef src = CGImageSourceCreateWithData(data, NULL);
    CFRelease(data);
    if (!src) return REFC_UNSUPPORTED;
    int max = job->width;
    CFNumberRef m = CFNumberCreate(NULL, kCFNumberIntType, &max);
    CFTypeRef keys[] = {kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceThumbnailMaxPixelSize,
                        kCGImageSourceCreateThumbnailWithTransform};
    CFTypeRef vals[] = {kCFBooleanTrue, m, kCFBooleanFalse};
    CFDictionaryRef opts = CFDictionaryCreate(NULL, keys, vals, 3, &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    CGImageRef img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts);
    CFRelease(opts);
    CFRelease(m);
    CFRelease(src);
    if (!img) return 6;
    int rc = write_cgimage(img, job->to, job->quality < 0 ? 85 : job->quality, res);
    CGImageRelease(img);
    return rc;
}

static int encode_imageio(const job_t *job, result_t *res, const char *fmt) {
    if (!uti_for(fmt)) return REFC_UNSUPPORTED;
    int w = job->in_w, h = job->in_h;
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    CFDataRef raw = CFDataCreateWithBytesNoCopy(NULL, job->in, (CFIndex)job->in_len, kCFAllocatorNull);
    CGDataProviderRef prov = CGDataProviderCreateWithCFData(raw);
    CGImageRef img = CGImageCreate(w, h, 8, 32, (size_t)w * 4, cs,
                                   kCGBitmapByteOrderDefault | kCGImageAlphaLast, prov, NULL, false,
                                   kCGRenderingIntentDefault);
    CGDataProviderRelease(prov);
    CFRelease(raw);
    CGColorSpaceRelease(cs);
    if (!img) return 6;
    int rc = write_cgimage(img, fmt, job->quality < 0 ? 85 : job->quality, res);
    CGImageRelease(img);
    if (rc == 0) {
        res->w = w;
        res->h = h;
    }
    return rc;
}

static int enc_png(const job_t *j, result_t *r) { return encode_imageio(j, r, "png"); }
static int enc_jpeg(const job_t *j, result_t *r) { return encode_imageio(j, r, "jpeg"); }
static int enc_heic(const job_t *j, result_t *r) { return encode_imageio(j, r, "heic"); }
static int enc_avif(const job_t *j, result_t *r) { return encode_imageio(j, r, "avif"); }
static int enc_tiff(const job_t *j, result_t *r) { return encode_imageio(j, r, "tiff"); }

static const entry_t entries[] = {
    {"imageio", "decode", "jpeg", IIO_VER, decode_imageio},
    {"imageio", "decode", "png", IIO_VER, decode_imageio},
    {"imageio", "decode", "heic", IIO_VER, decode_imageio},
    {"imageio", "decode", "avif", IIO_VER, decode_imageio},
    {"imageio", "decode", "jxl", IIO_VER, decode_imageio},
    {"imageio", "decode", "raw", IIO_VER, decode_imageio},
    {"imageio", "decode", "tiff", IIO_VER, decode_imageio},
    {"imageio", "encode", "png", IIO_VER, enc_png},
    {"imageio", "encode", "jpeg", IIO_VER, enc_jpeg},
    {"imageio", "encode", "heic", IIO_VER, enc_heic},
    {"imageio", "encode", "avif", IIO_VER, enc_avif},
    {"imageio", "encode", "tiff", IIO_VER, enc_tiff},
    {"imageio", "thumb", "jpeg", IIO_VER, thumb_imageio},
    {"imageio", "thumb", "png", IIO_VER, thumb_imageio},
    {"imageio", "thumb", "heic", IIO_VER, thumb_imageio},
};

const entry_t *imageio_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
