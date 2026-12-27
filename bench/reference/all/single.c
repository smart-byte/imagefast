/* The libraries that are a single header each, and what the other libraries refer to but never call here. */
#include <stdio.h>
#include <jpeglib.h>
#include <jerror.h>
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PSD
#define STBI_ONLY_BMP
#define STBI_ONLY_TGA
#define STBI_ONLY_PNM
#define STBI_NO_STDIO
#include "stb_image.h"
#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STBI_WRITE_NO_STDIO
#include "stb_image_write.h"
#define STB_IMAGE_RESIZE_IMPLEMENTATION
#include "stb_image_resize2.h"
#define QOI_IMPLEMENTATION
#define QOI_NO_STDIO
#include "qoi.h"

/* -dead_strip drops only functions that nothing refers to. The functions below are referred to for work that this program never
   asks for, so each has a stand-in that returns an error, and the real one stays out. */
#define FAIL(name, result) size_t name(void) { return (size_t)(result); }

/* Brotli: libjxl compresses the metadata boxes of a JPEG XL file with it, if there are any. */
FAIL(BrotliEncoderCreateInstance, 0) FAIL(BrotliEncoderSetParameter, 0) FAIL(BrotliEncoderCompressStream, 0)
FAIL(BrotliEncoderIsFinished, 0) FAIL(BrotliEncoderDestroyInstance, 0)

/* libjxl: a second lossless encoder, for the lowest effort. */
FAIL(JxlFastLosslessPrepareFrame, 0) FAIL(JxlFastLosslessProcessFrame, 0) FAIL(JxlFastLosslessFreeFrameState, 0)

/* libtiff: compressions that imagefast does not read either. */
FAIL(TIFFInitLZMA, 0) FAIL(TIFFInitNeXT, 0) FAIL(TIFFInitPixarLog, 0) FAIL(TIFFInitSGILog, 0) FAIL(TIFFInitThunderScan, 0)

/* Zstandard: libtiff also writes with it, and its reader still knows the formats from before version 1.0 of 2016. */
FAIL(ZSTD_createCStream, 0) FAIL(ZSTD_initCStream, -1) FAIL(ZSTD_compressStream, -1) FAIL(ZSTD_endStream, -1)
FAIL(ZSTD_freeCStream, 0) FAIL(ZSTD_maxCLevel, 0)
#define OLD(v) \
    FAIL(ZBUFFv##v##_createDCtx, 0) FAIL(ZBUFFv##v##_decompressInitDictionary, -1) FAIL(ZBUFFv##v##_decompressContinue, -1) \
    FAIL(ZBUFFv##v##_freeDCtx, 0) FAIL(ZSTDv##v##_createDCtx, 0) FAIL(ZSTDv##v##_decompress_usingDict, -1) FAIL(ZSTDv##v##_freeDCtx, 0) \
    FAIL(ZSTDv##v##_getFrameParams, -1) \
    void ZSTDv##v##_findFrameSizeInfoLegacy(const void *p, size_t n, size_t *size, unsigned long long *bound) { *size = (size_t)-1; *bound = 0; }
OLD(05) OLD(06) OLD(07)

/* libjpeg-turbo: writing with 12 or 16 bits, lossless JPEG, arithmetic coding when writing, and palettes. */
#define FAIL_JPEG(name) void name(j_common_ptr c) { ERREXIT(c, JERR_NOT_COMPILED); }
FAIL_JPEG(j12init_color_converter) FAIL_JPEG(j12init_downsampler) FAIL_JPEG(j12init_c_prep_controller) FAIL_JPEG(j12init_forward_dct)
FAIL_JPEG(j12init_c_coef_controller) FAIL_JPEG(j12init_c_main_controller) FAIL_JPEG(j12init_c_diff_controller) FAIL_JPEG(j12init_lossless_compressor)
FAIL_JPEG(j16init_color_converter) FAIL_JPEG(j16init_downsampler) FAIL_JPEG(j16init_c_prep_controller) FAIL_JPEG(j16init_c_main_controller)
FAIL_JPEG(j16init_c_diff_controller) FAIL_JPEG(j16init_lossless_compressor)
FAIL_JPEG(jinit_c_diff_controller) FAIL_JPEG(jinit_lossless_compressor) FAIL_JPEG(jinit_lhuff_encoder) FAIL_JPEG(jinit_arith_encoder)
FAIL_JPEG(j12init_d_diff_controller) FAIL_JPEG(j12init_lossless_decompressor)
FAIL_JPEG(j16init_color_deconverter) FAIL_JPEG(j16init_upsampler) FAIL_JPEG(j16init_d_post_controller) FAIL_JPEG(j16init_d_main_controller)
FAIL_JPEG(j16init_d_diff_controller) FAIL_JPEG(j16init_lossless_decompressor)
FAIL_JPEG(jinit_d_diff_controller) FAIL_JPEG(jinit_lossless_decompressor) FAIL_JPEG(jinit_lhuff_decoder)
FAIL_JPEG(jinit_1pass_quantizer) FAIL_JPEG(jinit_2pass_quantizer) FAIL_JPEG(j12init_1pass_quantizer) FAIL_JPEG(j12init_2pass_quantizer)
