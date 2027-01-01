/* libtiff 4.7.2 (TIFFReadRGBAImageOriented: strips and tiles, any photometric, 8 or 16 bit)
 * and giflib 6.1.3 (first frame composed onto a transparent logical screen). Decode only. */
#include <stdlib.h>
#include <string.h>

#include <gif_lib.h>
#include <tiffio.h>

#include "refc.h"

#define TIFF_VER "4.7.2"
#define GIF_VER "6.1.3"

typedef struct { const uint8_t *p; size_t n, pos; } mem_t;

static tsize_t t_read(thandle_t h, tdata_t buf, tsize_t size) {
    mem_t *m = (mem_t *)h;
    size_t left = m->n - m->pos;
    size_t take = (size_t)size < left ? (size_t)size : left;
    memcpy(buf, m->p + m->pos, take);
    m->pos += take;
    return (tsize_t)take;
}
static tsize_t t_write(thandle_t h, tdata_t buf, tsize_t size) { (void)h; (void)buf; (void)size; return 0; }
static toff_t t_seek(thandle_t h, toff_t off, int whence) {
    mem_t *m = (mem_t *)h;
    long long base = whence == SEEK_SET ? 0 : whence == SEEK_CUR ? (long long)m->pos : (long long)m->n;
    long long np = base + (long long)off;
    if (np < 0 || (size_t)np > m->n) return (toff_t)-1;
    m->pos = (size_t)np;
    return (toff_t)np;
}
static int t_close(thandle_t h) { (void)h; return 0; }
static toff_t t_size(thandle_t h) { return (toff_t)((mem_t *)h)->n; }
static int t_map(thandle_t h, tdata_t *base, toff_t *size) { (void)h; (void)base; (void)size; return 0; }
static void t_unmap(thandle_t h, tdata_t base, toff_t size) { (void)h; (void)base; (void)size; }

static int decode_tiff(const job_t *job, result_t *res) {
    if (job->in_len < 4) return REFC_UNSUPPORTED;
    const uint8_t *p = job->in;
    int le = p[0] == 'I' && p[1] == 'I' && p[2] == 42 && p[3] == 0;
    int be = p[0] == 'M' && p[1] == 'M' && p[2] == 0 && p[3] == 42;
    if (!le && !be) return REFC_UNSUPPORTED;
    mem_t m = {job->in, job->in_len, 0};
    TIFF *tif = TIFFClientOpen("mem", "r", (thandle_t)&m, t_read, t_write, t_seek, t_close, t_size, t_map, t_unmap);
    if (!tif) return 6;
    uint32_t w = 0, h = 0;
    TIFFGetField(tif, TIFFTAG_IMAGEWIDTH, &w);
    TIFFGetField(tif, TIFFTAG_IMAGELENGTH, &h);
    uint32_t *raster = _TIFFmalloc((tmsize_t)w * h * sizeof(uint32_t));
    if (!raster) { TIFFClose(tif); return 6; }
    int ok = TIFFReadRGBAImageOriented(tif, w, h, raster, ORIENTATION_TOPLEFT, 0);
    TIFFClose(tif);
    if (!ok) { _TIFFfree(raster); return 6; }
    uint8_t *out = malloc((size_t)w * h * 4);
    size_t n = (size_t)w * h;
    for (size_t i = 0; i < n; i++) {
        uint32_t v = raster[i];   /* ABGR in host order: R in the low byte */
        out[4 * i] = (uint8_t)TIFFGetR(v);
        out[4 * i + 1] = (uint8_t)TIFFGetG(v);
        out[4 * i + 2] = (uint8_t)TIFFGetB(v);
        out[4 * i + 3] = (uint8_t)TIFFGetA(v);
    }
    _TIFFfree(raster);
    res->out = out;
    res->out_len = n * 4;
    res->w = (int)w;
    res->h = (int)h;
    res->threads_used = 1;
    return 0;
}

static int gif_read(GifFileType *g, GifByteType *buf, int len) {
    mem_t *m = (mem_t *)g->UserData;
    size_t left = m->n - m->pos;
    size_t take = (size_t)len < left ? (size_t)len : left;
    memcpy(buf, m->p + m->pos, take);
    m->pos += take;
    return (int)take;
}

static int decode_gif(const job_t *job, result_t *res) {
    if (job->in_len < 6 || (memcmp(job->in, "GIF87a", 6) && memcmp(job->in, "GIF89a", 6))) return REFC_UNSUPPORTED;
    mem_t m = {job->in, job->in_len, 0};
    int err = 0;
    GifFileType *g = DGifOpen(&m, gif_read, &err);
    if (!g) return 6;
    int rc = 6, trans = -1;
    uint8_t *out = NULL;
    uint8_t *idx = NULL;
    int code = 0;
    GifRecordType rt;
    do {
        if (DGifGetRecordType(g, &rt) != GIF_OK) goto done;
        if (rt == EXTENSION_RECORD_TYPE) {
            GifByteType *ext = NULL;
            if (DGifGetExtension(g, &code, &ext) != GIF_OK) goto done;
            while (ext) {
                if (code == GRAPHICS_EXT_FUNC_CODE && ext[0] >= 4 && (ext[1] & 1)) trans = ext[4];
                if (DGifGetExtensionNext(g, &ext) != GIF_OK) goto done;
            }
        }
    } while (rt != IMAGE_DESC_RECORD_TYPE && rt != TERMINATE_RECORD_TYPE);
    if (rt != IMAGE_DESC_RECORD_TYPE) goto done;
    if (DGifGetImageDesc(g) != GIF_OK) goto done;
    {
        int fw = g->Image.Width, fh = g->Image.Height;
        int cw = g->SWidth, ch = g->SHeight;
        if (cw <= 0 || ch <= 0) { cw = fw; ch = fh; }
        ColorMapObject *cm = g->Image.ColorMap ? g->Image.ColorMap : g->SColorMap;
        if (!cm) goto done;
        idx = malloc((size_t)fw * fh);
        /* Interlaced frames store every eighth row first, then those in between. */
        static const int from[] = {0, 4, 2, 1}, step[] = {8, 8, 4, 2};
        for (int pass = 0; pass < (g->Image.Interlace ? 4 : 1); pass++)
            for (int y = from[pass]; y < fh; y += g->Image.Interlace ? step[pass] : 1)
                if (DGifGetLine(g, idx + (size_t)y * fw, fw) != GIF_OK) goto done;
        out = calloc((size_t)cw * ch, 4);
        for (int y = 0; y < fh; y++) {
            int oy = g->Image.Top + y;
            if (oy < 0 || oy >= ch) continue;
            for (int x = 0; x < fw; x++) {
                int ox = g->Image.Left + x;
                if (ox < 0 || ox >= cw) continue;
                int c = idx[(size_t)y * fw + x];
                if (c == trans || c >= cm->ColorCount) continue;
                uint8_t *d = out + ((size_t)oy * cw + ox) * 4;
                d[0] = cm->Colors[c].Red;
                d[1] = cm->Colors[c].Green;
                d[2] = cm->Colors[c].Blue;
                d[3] = 255;
            }
        }
        res->out = out;
        res->out_len = (size_t)cw * ch * 4;
        res->w = cw;
        res->h = ch;
        res->threads_used = 1;
        out = NULL;
        rc = 0;
    }
done:
    free(out);
    free(idx);
    DGifCloseFile(g, &err);
    return rc;
}

static const entry_t entries[] = {
    {"libtiff", "decode", "tiff", TIFF_VER, decode_tiff},
    {"giflib", "decode", "gif", GIF_VER, decode_gif},
};

const entry_t *tiff_gif_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
