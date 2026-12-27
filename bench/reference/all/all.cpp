// all.cpp: what imagefast covers, from as few C and C++ libraries as possible, behind one function. It is here to be weighed,
// so the glue is short, but every format works: try.cpp runs files through it.
#include <csetjmp>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

#include <gif_lib.h>
#include <jpeglib.h>
#include <jxl/cms.h>
#include <jxl/decode.h>
#include <jxl/encode.h>
#include <jxl/thread_parallel_runner.h>
#include <lcms2.h>
#include <libheif/heif.h>
#include <libheif/heif_sequences.h>
#include <libraw/libraw.h>
#include <png.h>
#include <tiffio.h>
#include <webp/demux.h>
#include <webp/encode.h>
extern "C" {
#include "qoi.h"
#include "stb_image.h"
#include "stb_image_resize2.h"
#include "stb_image_write.h"
// In the library, but in none of its headers.
int GifQuantizeBuffer(unsigned, unsigned, int *, const GifByteType *, const GifByteType *, const GifByteType *, GifByteType *, GifColorType *);
}

typedef std::vector<uint8_t> Bytes;
struct Picture { Bytes rgba, icc; uint32_t w = 0, h = 0; };
static void room(Picture &o, uint32_t w, uint32_t h) { o.w = w; o.h = h; o.rgba.assign((size_t)w * h * 4, 255); }

struct JpegError { jpeg_error_mgr base; jmp_buf back; };
static void jpeg_fail(j_common_ptr c) { longjmp(((JpegError *)c->err)->back, 1); }

static bool read_jpeg(const uint8_t *p, size_t n, Picture &o) {
    jpeg_decompress_struct c;
    JpegError e;
    c.err = jpeg_std_error(&e.base);
    e.base.error_exit = jpeg_fail;
    if (setjmp(e.back)) { jpeg_destroy_decompress(&c); return false; }
    jpeg_create_decompress(&c);
    jpeg_mem_src(&c, p, n);
    jpeg_save_markers(&c, JPEG_APP0 + 2, 0xffff);
    jpeg_read_header(&c, TRUE);
    JOCTET *icc = nullptr;
    unsigned length = 0;
    if (jpeg_read_icc_profile(&c, &icc, &length)) { o.icc.assign(icc, icc + length); free(icc); }
    const bool inks = c.jpeg_color_space == JCS_CMYK || c.jpeg_color_space == JCS_YCCK;
    c.out_color_space = inks ? JCS_CMYK : JCS_EXT_RGBA;
    jpeg_start_decompress(&c);
    room(o, c.output_width, c.output_height);
    std::vector<J12SAMPLE> deep(c.data_precision > 8 ? (size_t)c.output_width * 4 : 0);
    while (c.output_scanline < c.output_height) {
        uint8_t *row = &o.rgba[(size_t)c.output_scanline * o.w * 4];
        if (deep.empty()) { jpeg_read_scanlines(&c, &row, 1); }
        else { J12SAMPLE *d = deep.data(); jpeg12_read_scanlines(&c, &d, 1); for (size_t i = 0; i < deep.size(); i++) row[i] = (uint8_t)(deep[i] >> 4); }
        if (inks) for (uint32_t x = 0; x < o.w; x++) { uint8_t *q = row + 4 * x; for (int k = 0; k < 3; k++) q[k] = (uint8_t)(q[k] * q[3] / 255); q[3] = 255; }
    }
    if (inks) o.icc.clear();
    jpeg_finish_decompress(&c);
    jpeg_destroy_decompress(&c);
    return true;
}

struct Reader { const uint8_t *p; size_t n, at; };
static void png_feed(png_structp s, png_bytep out, size_t k) {
    Reader *r = (Reader *)png_get_io_ptr(s);
    if (k > r->n - r->at) png_error(s, "short");
    memcpy(out, r->p + r->at, k);
    r->at += k;
}
static bool read_png(const uint8_t *p, size_t n, Picture &o) {
    png_structp s = png_create_read_struct(PNG_LIBPNG_VER_STRING, nullptr, nullptr, nullptr);
    png_infop i = png_create_info_struct(s);
    Reader r = {p, n, 0};
    std::vector<png_bytep> rows;
    if (setjmp(png_jmpbuf(s))) { png_destroy_read_struct(&s, &i, nullptr); return false; }
    png_set_read_fn(s, &r, png_feed);
    png_read_info(s, i);
    png_charp name;
    int method;
    png_bytep icc;
    png_uint_32 length;
    if (png_get_iCCP(s, i, &name, &method, &icc, &length)) o.icc.assign(icc, icc + length);
    else png_set_alpha_mode(s, PNG_ALPHA_PNG, PNG_DEFAULT_sRGB);
    png_set_expand(s);
    png_set_scale_16(s);
    png_set_gray_to_rgb(s);
    png_set_add_alpha(s, 255, PNG_FILLER_AFTER);
    png_set_interlace_handling(s);
    png_read_update_info(s, i);
    room(o, png_get_image_width(s, i), png_get_image_height(s, i));
    for (uint32_t y = 0; y < o.h; y++) rows.push_back(&o.rgba[(size_t)y * o.w * 4]);
    png_read_image(s, rows.data());
    png_destroy_read_struct(&s, &i, nullptr);
    return true;
}

static bool read_webp(const uint8_t *p, size_t n, Picture &o) {
    WebPData data = {p, n};
    WebPAnimDecoder *d = WebPAnimDecoderNew(&data, nullptr);
    if (!d) return false;
    WebPAnimInfo info;
    WebPAnimDecoderGetInfo(d, &info);
    uint8_t *frame;
    int time;
    const bool fine = WebPAnimDecoderGetNext(d, &frame, &time);
    if (fine) { room(o, info.canvas_width, info.canvas_height); memcpy(o.rgba.data(), frame, o.rgba.size()); }
    WebPChunkIterator chunk;
    if (WebPDemuxGetChunk(WebPAnimDecoderGetDemuxer(d), "ICCP", 1, &chunk)) { o.icc.assign(chunk.chunk.bytes, chunk.chunk.bytes + chunk.chunk.size); WebPDemuxReleaseChunkIterator(&chunk); }
    WebPAnimDecoderDelete(d);
    return fine;
}

static bool read_heif(const uint8_t *p, size_t n, Picture &o) {
    heif_context *c = heif_context_alloc();
    heif_image_handle *h = nullptr;
    heif_image *img = nullptr;
    const bool still = !heif_context_read_from_memory_without_copy(c, p, n, nullptr).code && !heif_context_get_primary_image_handle(c, &h).code &&
                       !heif_decode_image(h, &img, heif_colorspace_RGB, heif_chroma_interleaved_RGBA, nullptr).code;
    // The first frame of an animation without a still picture. An error for one of its other tracks does no harm.
    if (heif_track *t = !still && heif_context_has_sequence(c) ? heif_context_get_track(c, 0) : nullptr) {
        heif_track_decode_next_image(t, &img, heif_colorspace_RGB, heif_chroma_interleaved_RGBA, nullptr);
        heif_track_release(t);
    }
    if (img) {
        int stride;
        const uint8_t *q = heif_image_get_plane_readonly(img, heif_channel_interleaved, &stride);
        room(o, heif_image_get_width(img, heif_channel_interleaved), heif_image_get_height(img, heif_channel_interleaved));
        for (uint32_t y = 0; y < o.h; y++) memcpy(&o.rgba[(size_t)y * o.w * 4], q + (size_t)y * stride, (size_t)o.w * 4);
        o.icc.resize(h ? heif_image_handle_get_raw_color_profile_size(h) : 0);
        if (!o.icc.empty()) heif_image_handle_get_raw_color_profile(h, o.icc.data());
        heif_image_release(img);
    }
    if (h) heif_image_handle_release(h);
    heif_context_free(c);
    return img != nullptr;
}

static bool read_jxl(const uint8_t *p, size_t n, Picture &o) {
    JxlDecoder *d = JxlDecoderCreate(nullptr);
    void *pool = JxlThreadParallelRunnerCreate(nullptr, JxlThreadParallelRunnerDefaultNumWorkerThreads());
    JxlDecoderSetParallelRunner(d, JxlThreadParallelRunner, pool);
    JxlDecoderSubscribeEvents(d, JXL_DEC_BASIC_INFO | JXL_DEC_COLOR_ENCODING | JXL_DEC_FULL_IMAGE);
    JxlDecoderSetCms(d, *JxlGetDefaultCms());
    JxlDecoderSetUnpremultiplyAlpha(d, JXL_TRUE);
    JxlDecoderSetInput(d, p, n);
    JxlDecoderCloseInput(d);
    const JxlPixelFormat format = {4, JXL_TYPE_UINT8, JXL_NATIVE_ENDIAN, 0};
    bool fine = false;
    for (;;) {
        const JxlDecoderStatus s = JxlDecoderProcessInput(d);
        if (s == JXL_DEC_BASIC_INFO) { JxlBasicInfo i; JxlDecoderGetBasicInfo(d, &i); room(o, i.xsize, i.ysize); }
        else if (s == JXL_DEC_COLOR_ENCODING) { JxlColorEncoding srgb; JxlColorEncodingSetToSRGB(&srgb, JXL_FALSE); JxlDecoderSetOutputColorProfile(d, &srgb, nullptr, 0); }
        else if (s == JXL_DEC_NEED_IMAGE_OUT_BUFFER) JxlDecoderSetImageOutBuffer(d, &format, o.rgba.data(), o.rgba.size());
        else { fine = s == JXL_DEC_FULL_IMAGE || s == JXL_DEC_SUCCESS; break; }
    }
    JxlDecoderDestroy(d);
    JxlThreadParallelRunnerDestroy(pool);
    return fine;
}

// LibRaw develops with these four only on demand. dcraw_process() turns the exception into an error.
void LibRaw::dcb(int, int) { throw LIBRAW_EXCEPTION_UNSUPPORTED_FORMAT; }
void LibRaw::fbdd(int) { throw LIBRAW_EXCEPTION_UNSUPPORTED_FORMAT; }
void LibRaw::dht_interpolate() { throw LIBRAW_EXCEPTION_UNSUPPORTED_FORMAT; }
void LibRaw::aahd_interpolate() { throw LIBRAW_EXCEPTION_UNSUPPORTED_FORMAT; }
static bool read_raw(const uint8_t *p, size_t n, bool camera_jpeg, Picture &o) {
    LibRaw *r = new LibRaw;
    bool fine = r->open_buffer(p, n) == 0;
    int e = 0;
    if (fine && camera_jpeg && r->unpack_thumb() == 0) {
        libraw_processed_image_t *t = r->dcraw_make_mem_thumb(&e);
        const bool jpeg = t && t->type == LIBRAW_IMAGE_JPEG && read_jpeg(t->data, t->data_size, o);
        if (t) LibRaw::dcraw_clear_mem(t);
        if (jpeg) { delete r; return true; }
    }
    fine = fine && r->unpack() == 0 && r->dcraw_process() == 0;
    libraw_processed_image_t *m = fine ? r->dcraw_make_mem_image(&e) : nullptr;
    if (m) {
        room(o, m->width, m->height);
        for (size_t i = 0; i < (size_t)o.w * o.h; i++) for (int k = 0; k < 3; k++) o.rgba[i * 4 + k] = m->data[i * m->colors + (m->colors == 3 ? k : 0)];
        LibRaw::dcraw_clear_mem(m);
    }
    delete r;
    return m != nullptr;
}

static tmsize_t tiff_read(thandle_t h, void *out, tmsize_t k) {
    Reader *r = (Reader *)h;
    const size_t left = r->at < r->n ? r->n - r->at : 0, m = (size_t)k < left ? (size_t)k : left;
    memcpy(out, r->p + r->at, m);
    r->at += m;
    return (tmsize_t)m;
}
static tmsize_t tiff_write(thandle_t, void *, tmsize_t) { return 0; }
static toff_t tiff_seek(thandle_t h, toff_t to, int whence) {
    Reader *r = (Reader *)h;
    return r->at = whence == SEEK_SET ? to : whence == SEEK_CUR ? r->at + to : r->n + to;
}
static int tiff_close(thandle_t) { return 0; }
static toff_t tiff_size(thandle_t h) { return ((Reader *)h)->n; }
static bool read_tiff(const uint8_t *p, size_t n, Picture &o) {
    Reader r = {p, n, 0};
    TIFF *t = TIFFClientOpen("memory", "rm", &r, tiff_read, tiff_write, tiff_seek, tiff_close, tiff_size, nullptr, nullptr);
    if (!t) return false;
    uint32_t w = 0, h = 0, length = 0;
    void *icc;
    TIFFGetField(t, TIFFTAG_IMAGEWIDTH, &w);
    TIFFGetField(t, TIFFTAG_IMAGELENGTH, &h);
    if (TIFFGetField(t, TIFFTAG_ICCPROFILE, &length, &icc)) o.icc.assign((uint8_t *)icc, (uint8_t *)icc + length);
    room(o, w, h);
    const bool fine = TIFFReadRGBAImageOriented(t, w, h, (uint32_t *)o.rgba.data(), ORIENTATION_TOPLEFT, 0);
    TIFFClose(t);
    return fine;
}

static int gif_read(GifFileType *g, GifByteType *out, int k) { return (int)tiff_read((thandle_t)g->UserData, out, k); }
static bool read_gif(const uint8_t *p, size_t n, Picture &o) {
    Reader r = {p, n, 0};
    int e;
    GifFileType *g = DGifOpen(&r, gif_read, &e);
    if (!g) return false;
    const bool fine = DGifSlurp(g) == GIF_OK && g->ImageCount > 0;
    if (fine) {
        room(o, g->SWidth, g->SHeight);
        memset(o.rgba.data(), 0, o.rgba.size());
        const SavedImage &f = g->SavedImages[0];
        const ColorMapObject *m = f.ImageDesc.ColorMap ? f.ImageDesc.ColorMap : g->SColorMap;
        GraphicsControlBlock b;
        const int none = DGifSavedExtensionToGCB(g, 0, &b) == GIF_OK ? b.TransparentColor : -1;
        for (int y = 0; m && y < f.ImageDesc.Height; y++) for (int x = 0; x < f.ImageDesc.Width; x++) {
            const int c = f.RasterBits[(size_t)y * f.ImageDesc.Width + x];
            const size_t X = f.ImageDesc.Left + x, Y = f.ImageDesc.Top + y;
            if (c == none || c >= m->ColorCount || X >= o.w || Y >= o.h) continue;
            const uint8_t q[4] = {m->Colors[c].Red, m->Colors[c].Green, m->Colors[c].Blue, 255};
            memcpy(&o.rgba[(Y * o.w + X) * 4], q, 4);
        }
    }
    DGifCloseFile(g, &e);
    return fine;
}

static bool read_stb(const uint8_t *p, size_t n, Picture &o) {
    int w, h, k;
    uint8_t *q = stbi_load_from_memory(p, (int)n, &w, &h, &k, 4);
    if (!q) return false;
    room(o, w, h);
    memcpy(o.rgba.data(), q, o.rgba.size());
    stbi_image_free(q);
    return true;
}
static bool read_bmp(const uint8_t *p, size_t n, Picture &o) {
    int32_t height = 0;
    if (n >= 54 && p[14] >= 40) memcpy(&height, p + 22, 4);
    if (height >= 0) return read_stb(p, n, o);
    // stb_image 2.34 refuses the negative height of a file that begins with the top row.
    Bytes b(p, p + n);
    height = -height;
    memcpy(&b[22], &height, 4);
    stbi_set_flip_vertically_on_load_thread(1);
    const bool fine = read_stb(b.data(), n, o);
    stbi_set_flip_vertically_on_load_thread(0);
    return fine;
}
static bool read_qoi(const uint8_t *p, size_t n, Picture &o) {
    qoi_desc d;
    void *q = qoi_decode(p, (int)n, &d, 4);
    if (!q) return false;
    room(o, d.width, d.height);
    memcpy(o.rgba.data(), q, o.rgba.size());
    free(q);
    return true;
}
// No library here reads icons. The best entry, the largest or else the deepest, is a PNG file or a BMP without its file header.
static bool read_ico(const uint8_t *p, size_t n, Picture &o) {
    const uint8_t *best = nullptr;
    const auto rank = [p](const uint8_t *e) { return (e[0] ? e[0] : 256) * 256 + (p[2] == 1 ? e[6] : 0); };
    for (int i = 0; i < p[4] && 6 + 16 * (size_t)(i + 1) <= n; i++) { const uint8_t *e = p + 6 + 16 * i; if (!best || rank(e) > rank(best)) best = e; }
    if (!best) return false;
    uint32_t size, at;
    memcpy(&size, best + 8, 4);
    memcpy(&at, best + 12, 4);
    if ((size_t)at + size > n || size < 40) return false;
    if (p[at] == 0x89) return read_png(p + at, size, o);
    Bytes b(14 + size);
    memcpy(&b[14], p + at, size);
    uint32_t height, used, total = (uint32_t)b.size();
    uint16_t depth;
    memcpy(&height, &b[22], 4);
    memcpy(&depth, &b[28], 2);
    memcpy(&used, &b[46], 4);
    height /= 2;
    memcpy(&b[22], &height, 4);
    const uint32_t start = 14 + 40 + (depth <= 8 ? 4 * (used ? used : 1u << depth) : 0);
    b[0] = 'B'; b[1] = 'M';
    memcpy(&b[2], &total, 4);
    memcpy(&b[10], &start, 4);
    if (!read_stb(b.data(), b.size(), o)) return false;
    // Transparency is in the fourth byte of a pixel or, if there is none, in a mask of one bit per pixel behind the picture.
    const size_t row = ((size_t)o.w * depth + 31) / 32 * 4, mask = start + row * o.h, step = ((size_t)o.w + 31) / 32 * 4;
    bool deep = false;
    for (size_t i = start + 3; depth == 32 && i < mask && i < b.size(); i += 4) deep |= b[i] != 0;
    if ((deep ? mask : mask + step * o.h) > b.size()) return true;
    for (size_t y = 0; y < o.h; y++) for (size_t x = 0; x < o.w; x++) {
        const size_t up = o.h - 1 - y;
        o.rgba[(y * o.w + x) * 4 + 3] = deep ? b[start + up * row + x * 4 + 3] : b[mask + up * step + x / 8] >> (7 - x % 8) & 1 ? 0 : 255;
    }
    return true;
}

static bool read_any(const uint8_t *p, size_t n, bool camera_jpeg, Picture &o) {
    if (n < 12) return false;
    if (p[0] == 0xff && p[1] == 0xd8) return read_jpeg(p, n, o);
    if (!memcmp(p, "\x89PNG", 4)) return read_png(p, n, o);
    if (!memcmp(p, "RIFF", 4) && !memcmp(p + 8, "WEBP", 4)) return read_webp(p, n, o);
    if (!memcmp(p, "GIF8", 4)) return read_gif(p, n, o);
    if (!memcmp(p, "qoif", 4)) return read_qoi(p, n, o);
    if ((p[0] == 0xff && p[1] == 0x0a) || !memcmp(p, "\0\0\0\x0cJXL ", 8)) return read_jxl(p, n, o);
    if (!memcmp(p + 4, "ftyp", 4) && memcmp(p + 8, "crx ", 4)) return read_heif(p, n, o);
    // The header of an uncompressed TGA file differs only in the two bytes that count the entries of an icon.
    if (!p[0] && !p[1] && (p[2] == 1 || p[2] == 2) && !p[3] && (p[4] || p[5])) return read_ico(p, n, o);
    if (!memcmp(p, "BM", 2)) return read_bmp(p, n, o);
    if (!memcmp(p, "8BPS", 4) || (p[0] == 'P' && p[1] >= '1' && p[1] <= '7')) return read_stb(p, n, o);
    if (read_raw(p, n, camera_jpeg, o)) return true;
    return !memcmp(p, "II", 2) || !memcmp(p, "MM", 2) ? read_tiff(p, n, o) : read_stb(p, n, o);
}

static void to_srgb(Picture &o) {
    if (o.icc.empty()) return;
    cmsHPROFILE from = cmsOpenProfileFromMem(o.icc.data(), (cmsUInt32Number)o.icc.size()), to = cmsCreate_sRGBProfile();
    if (from && cmsGetColorSpace(from) == cmsSigRgbData) {
        cmsHTRANSFORM t = cmsCreateTransform(from, TYPE_RGBA_8, to, TYPE_RGBA_8, INTENT_RELATIVE_COLORIMETRIC, cmsFLAGS_COPY_ALPHA);
        if (t) { cmsDoTransform(t, o.rgba.data(), o.rgba.data(), o.w * o.h); cmsDeleteTransform(t); }
    }
    if (from) cmsCloseProfile(from);
    cmsCloseProfile(to);
}

static void append(void *to, void *p, int k) { Bytes &b = *(Bytes *)to; b.insert(b.end(), (uint8_t *)p, (uint8_t *)p + k); }
static int gif_write(GifFileType *g, const GifByteType *p, int k) { append(g->UserData, (void *)p, k); return k; }
static heif_error heif_write(heif_context *, const void *p, size_t k, void *to) { append(to, (void *)p, (int)k); return {heif_error_Ok, heif_suberror_Unspecified, ""}; }

static bool write_jpeg(const Picture &i, int quality, Bytes &out) {
    jpeg_compress_struct c;
    JpegError e;
    unsigned char *q = nullptr;
    unsigned long length = 0;
    c.err = jpeg_std_error(&e.base);
    e.base.error_exit = jpeg_fail;
    if (setjmp(e.back)) { jpeg_destroy_compress(&c); return false; }
    jpeg_create_compress(&c);
    jpeg_mem_dest(&c, &q, &length);
    c.image_width = i.w; c.image_height = i.h; c.input_components = 4; c.in_color_space = JCS_EXT_RGBA;
    jpeg_set_defaults(&c);
    jpeg_set_quality(&c, quality, TRUE);
    jpeg_start_compress(&c, TRUE);
    while (c.next_scanline < c.image_height) { JSAMPROW row = (JSAMPROW)&i.rgba[(size_t)c.next_scanline * i.w * 4]; jpeg_write_scanlines(&c, &row, 1); }
    jpeg_finish_compress(&c);
    jpeg_destroy_compress(&c);
    out.assign(q, q + length);
    free(q);
    return true;
}
static bool write_avif(const Picture &i, int quality, Bytes &out) {
    heif_context *c = heif_context_alloc();
    heif_encoder *e = nullptr;
    heif_image *img = nullptr;
    heif_writer w = {1, heif_write};
    // At preset 8 a file is as good for its size as one from imagefast. The default is 12.
    bool fine = !heif_context_get_encoder_for_format(c, heif_compression_AV1, &e).code && !heif_encoder_set_lossy_quality(e, quality).code &&
                !heif_encoder_set_parameter_integer(e, "speed", 8).code &&
                !heif_image_create(i.w, i.h, heif_colorspace_RGB, heif_chroma_interleaved_RGBA, &img).code &&
                !heif_image_add_plane(img, heif_channel_interleaved, i.w, i.h, 8).code;
    if (fine) {
        int stride;
        uint8_t *q = heif_image_get_plane(img, heif_channel_interleaved, &stride);
        for (uint32_t y = 0; y < i.h; y++) memcpy(q + (size_t)y * stride, &i.rgba[(size_t)y * i.w * 4], (size_t)i.w * 4);
        fine = !heif_context_encode_image(c, img, e, nullptr, nullptr).code && !heif_context_write(c, &w, &out).code;
    }
    if (img) heif_image_release(img);
    if (e) heif_encoder_release(e);
    heif_context_free(c);
    return fine;
}
static bool write_jxl(const Picture &i, int quality, bool lossless, Bytes &out) {
    JxlEncoder *e = JxlEncoderCreate(nullptr);
    void *pool = JxlThreadParallelRunnerCreate(nullptr, JxlThreadParallelRunnerDefaultNumWorkerThreads());
    JxlEncoderSetParallelRunner(e, JxlThreadParallelRunner, pool);
    JxlBasicInfo b;
    JxlEncoderInitBasicInfo(&b);
    b.xsize = i.w; b.ysize = i.h; b.bits_per_sample = b.alpha_bits = 8; b.num_color_channels = 3; b.num_extra_channels = 1; b.uses_original_profile = lossless;
    JxlColorEncoding srgb;
    JxlColorEncodingSetToSRGB(&srgb, JXL_FALSE);
    const JxlPixelFormat format = {4, JXL_TYPE_UINT8, JXL_NATIVE_ENDIAN, 0};
    JxlEncoderSetBasicInfo(e, &b);
    JxlEncoderSetColorEncoding(e, &srgb);
    JxlEncoderFrameSettings *s = JxlEncoderFrameSettingsCreate(e, nullptr);
    if (lossless) JxlEncoderSetFrameLossless(s, JXL_TRUE); else JxlEncoderSetFrameDistance(s, JxlEncoderDistanceFromQuality((float)quality));
    JxlEncoderAddImageFrame(s, &format, i.rgba.data(), i.rgba.size());
    JxlEncoderCloseInput(e);
    JxlEncoderStatus st = JXL_ENC_NEED_MORE_OUTPUT;
    while (st == JXL_ENC_NEED_MORE_OUTPUT) { uint8_t part[65536], *next = part; size_t left = sizeof part; st = JxlEncoderProcessOutput(e, &next, &left); append(&out, part, (int)(next - part)); }
    JxlEncoderDestroy(e);
    JxlThreadParallelRunnerDestroy(pool);
    return st == JXL_ENC_SUCCESS;
}
static bool write_png(const Picture &i, Bytes &out) {
    png_image m;
    memset(&m, 0, sizeof m);
    m.version = PNG_IMAGE_VERSION; m.width = i.w; m.height = i.h; m.format = PNG_FORMAT_RGBA;
    png_alloc_size_t size = PNG_IMAGE_PNG_SIZE_MAX(m);
    out.resize(size);
    const bool fine = png_image_write_to_memory(&m, out.data(), &size, 0, i.rgba.data(), 0, nullptr);
    out.resize(size);
    return fine;
}
static bool write_gif(const Picture &i, Bytes &out) {
    const size_t n = (size_t)i.w * i.h;
    Bytes part[3], index(n);
    for (int k = 0; k < 3; k++) { part[k].resize(n); for (size_t x = 0; x < n; x++) part[k][x] = i.rgba[4 * x + k]; }
    ColorMapObject *map = GifMakeMapObject(256, nullptr);
    int colours = 256, e;
    if (GifQuantizeBuffer(i.w, i.h, &colours, part[0].data(), part[1].data(), part[2].data(), index.data(), map->Colors) != GIF_OK) return false;
    GifFileType *g = EGifOpen(&out, gif_write, &e);
    EGifPutScreenDesc(g, i.w, i.h, 8, 0, map);
    EGifPutImageDesc(g, 0, 0, i.w, i.h, false, nullptr);
    for (uint32_t y = 0; y < i.h; y++) EGifPutLine(g, &index[(size_t)y * i.w], i.w);
    GifFreeMapObject(map);
    return EGifCloseFile(g, &e) == GIF_OK;
}

enum { JPEG, WEBP, WEBP_LOSSLESS, PNG_, GIF, BMP, QOI, PNM, TGA, AVIF, JXL, JXL_LOSSLESS };
static bool write_any(const Picture &i, int to, int quality, Bytes &out) {
    uint8_t *q = nullptr;
    switch (to) {
    case JPEG: return write_jpeg(i, quality, out);
    case WEBP: case WEBP_LOSSLESS: {
        const size_t n = to == WEBP ? WebPEncodeRGBA(i.rgba.data(), i.w, i.h, i.w * 4, (float)quality, &q) : WebPEncodeLosslessRGBA(i.rgba.data(), i.w, i.h, i.w * 4, &q);
        out.assign(q, q + n);
        WebPFree(q);
        return n > 0;
    }
    case PNG_: return write_png(i, out);
    case GIF: return write_gif(i, out);
    case BMP: return stbi_write_bmp_to_func(append, &out, i.w, i.h, 4, i.rgba.data());
    case TGA: return stbi_write_tga_to_func(append, &out, i.w, i.h, 4, i.rgba.data());
    case QOI: {
        qoi_desc d = {i.w, i.h, 4, QOI_SRGB};
        int n = 0;
        q = (uint8_t *)qoi_encode(i.rgba.data(), &d, &n);
        if (q) out.assign(q, q + n);
        free(q);
        return n > 0;
    }
    case PNM: {
        char head[64];
        append(&out, head, snprintf(head, sizeof head, "P6\n%u %u\n255\n", i.w, i.h));
        for (size_t x = 0; x < (size_t)i.w * i.h; x++) append(&out, (void *)&i.rgba[4 * x], 3);
        return true;
    }
    case AVIF: return write_avif(i, quality, out);
    case JXL: case JXL_LOSSLESS: return write_jxl(i, quality, to == JXL_LOSSLESS, out);
    }
    return false;
}

/// Any file to a smaller one in the format `to`; `out` is for the caller to free. Returns its length, or 0.
extern "C" __attribute__((visibility("default"))) size_t all_transcode(const uint8_t *bytes, size_t n, uint32_t width, int camera_jpeg, int to, int quality, uint8_t **out) {
    Picture a, b;
    if (!read_any(bytes, n, camera_jpeg, a) || !a.w || !a.h) return 0;
    to_srgb(a);
    if (width && width < a.w) {
        room(b, width, (uint32_t)((uint64_t)a.h * width / a.w) + 1);
        stbir_resize_uint8_srgb(a.rgba.data(), a.w, a.h, 0, b.rgba.data(), b.w, b.h, 0, STBIR_RGBA);
    } else b = a;
    Bytes file;
    if (!write_any(b, to, quality, file)) return 0;
    *out = (uint8_t *)malloc(file.size());
    memcpy(*out, file.data(), file.size());
    return file.size();
}
