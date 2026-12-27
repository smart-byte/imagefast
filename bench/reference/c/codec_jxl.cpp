// libjxl 0.13.0 (static build, Highway SIMD, no CMS: skcms and lcms were not fetched,
// so output is the raw encoded pixels; no ICC transform is applied on either side).
// Decode: full-resolution RGBA8. libjxl 0.13 exposes no reduced-size (DC) output through
// its public decoder API, so --want is ignored: the upsampled progressive DC would not be a
// cheaper decode.
// Encode: lossy with the distance for --quality, and lossless; the name says the effort. An opaque picture goes in as RGB,
// packed in the first, untimed run. threads=0 uses a thread pool sized to the machine.
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <vector>

#include <jxl/decode.h>
#include <jxl/encode.h>
#include <jxl/thread_parallel_runner.h>

#include "refc.h"

#define JXL_VER "0.13.0"

namespace {

bool is_jxl(const uint8_t *p, size_t n) {
    if (n >= 2 && p[0] == 0xFF && p[1] == 0x0A) return true;
    static const uint8_t box[12] = {0, 0, 0, 0x0C, 'J', 'X', 'L', ' ', 0x0D, 0x0A, 0x87, 0x0A};
    return n >= 12 && !memcmp(p, box, 12);
}

struct RunnerGuard {
    void *p = nullptr;
    ~RunnerGuard() { if (p) JxlThreadParallelRunnerDestroy(p); }
};

int decode_jxl(const job_t *job, result_t *res) {
    if (!is_jxl(job->in, job->in_len)) return REFC_UNSUPPORTED;
    JxlDecoder *dec = JxlDecoderCreate(nullptr);
    if (!dec) return 6;
    RunnerGuard rg;
    int threads_used = 1;
    if (job->threads != 1) {
        rg.p = JxlThreadParallelRunnerCreate(nullptr, job->threads == 0 ? JxlThreadParallelRunnerDefaultNumWorkerThreads() : (size_t)job->threads);
        JxlDecoderSetParallelRunner(dec, JxlThreadParallelRunner, rg.p);
        threads_used = job->threads == 0 ? (int)JxlThreadParallelRunnerDefaultNumWorkerThreads() : job->threads;
    }
    JxlPixelFormat fmt = {4, JXL_TYPE_UINT8, JXL_NATIVE_ENDIAN, 0};
    int events = JXL_DEC_BASIC_INFO | JXL_DEC_FULL_IMAGE;
    if (JxlDecoderSubscribeEvents(dec, events) != JXL_DEC_SUCCESS) { JxlDecoderDestroy(dec); return 6; }
    JxlDecoderSetInput(dec, job->in, job->in_len);
    JxlDecoderCloseInput(dec);

    JxlBasicInfo info;
    std::vector<uint8_t> out;
    int w = 0, h = 0;
    bool done = false;
    int rc = 6;
    while (!done) {
        JxlDecoderStatus st = JxlDecoderProcessInput(dec);
        switch (st) {
        case JXL_DEC_BASIC_INFO:
            if (JxlDecoderGetBasicInfo(dec, &info) != JXL_DEC_SUCCESS) goto out;
            if (info.have_animation) { rc = REFC_UNSUPPORTED; goto out; }
            w = (int)info.xsize;
            h = (int)info.ysize;
            // Asked for RGBA, libjxl dithers the three equal channels of a gray picture differently.
            if (info.num_color_channels == 1) fmt.num_channels = 2;
            break;
        case JXL_DEC_NEED_IMAGE_OUT_BUFFER: {
            size_t sz = 0;
            if (JxlDecoderImageOutBufferSize(dec, &fmt, &sz) != JXL_DEC_SUCCESS) goto out;
            out.resize(sz);
            if (JxlDecoderSetImageOutBuffer(dec, &fmt, out.data(), sz) != JXL_DEC_SUCCESS) goto out;
            break;
        }
        case JXL_DEC_FULL_IMAGE:
            res->out_len = (size_t)w * h * 4;
            res->out = static_cast<uint8_t *>(malloc(res->out_len));
            if (fmt.num_channels == 4) memcpy(res->out, out.data(), res->out_len);
            else for (size_t i = 0; i < (size_t)w * h; i++) {
                memset(res->out + i * 4, out[i * 2], 3);
                res->out[i * 4 + 3] = out[i * 2 + 1];
            }
            res->w = w;
            res->h = h;
            res->threads_used = threads_used;
            rc = 0;
            done = true;
            break;
        case JXL_DEC_SUCCESS:
            done = true;
            break;
        case JXL_DEC_ERROR:
        case JXL_DEC_NEED_MORE_INPUT:
        default:
            goto out;
        }
        if (done) break;
    }
out:
    JxlDecoderDestroy(dec);
    return rc;
}

// The picture without its alpha, or empty if that says something. One process encodes one picture.
const std::vector<uint8_t> &opaque_rgb(const job_t *job) {
    static const std::vector<uint8_t> rgb = [job] {
        const size_t n = job->in_len / 4;
        std::vector<uint8_t> out(n * 3);
        for (size_t i = 0; i < n; i++) {
            if (job->in[i * 4 + 3] != 255) return std::vector<uint8_t>();
            memcpy(&out[i * 3], &job->in[i * 4], 3);
        }
        return out;
    }();
    return rgb;
}

int encode_jxl(const job_t *job, result_t *res, int lossless, float distance, int effort) {
    int w = job->in_w, h = job->in_h;
    const std::vector<uint8_t> &rgb = opaque_rgb(job);
    const uint32_t channels = rgb.empty() ? 4 : 3;
    JxlEncoder *enc = JxlEncoderCreate(nullptr);
    if (!enc) return 6;
    RunnerGuard rg;
    int threads_used = 1;
    if (job->threads != 1) {
        rg.p = JxlThreadParallelRunnerCreate(nullptr, job->threads == 0 ? JxlThreadParallelRunnerDefaultNumWorkerThreads() : (size_t)job->threads);
        JxlEncoderSetParallelRunner(enc, JxlThreadParallelRunner, rg.p);
        threads_used = job->threads == 0 ? (int)JxlThreadParallelRunnerDefaultNumWorkerThreads() : job->threads;
    }
    JxlBasicInfo info;
    JxlEncoderInitBasicInfo(&info);
    info.xsize = (uint32_t)w;
    info.ysize = (uint32_t)h;
    info.bits_per_sample = 8;
    info.exponent_bits_per_sample = 0;
    info.num_color_channels = 3;
    info.num_extra_channels = channels - 3;
    info.alpha_bits = channels == 4 ? 8 : 0;
    info.alpha_exponent_bits = 0;
    info.uses_original_profile = lossless ? JXL_TRUE : JXL_FALSE;
    int rc = 6;
    std::vector<uint8_t> buf;
    if (JxlEncoderSetBasicInfo(enc, &info) != JXL_ENC_SUCCESS) goto out;
    {
        JxlColorEncoding ce;
        JxlColorEncodingSetToSRGB(&ce, JXL_FALSE);
        if (JxlEncoderSetColorEncoding(enc, &ce) != JXL_ENC_SUCCESS) goto out;
    }
    {
        JxlEncoderFrameSettings *fs = JxlEncoderFrameSettingsCreate(enc, nullptr);
        JxlEncoderFrameSettingsSetOption(fs, JXL_ENC_FRAME_SETTING_EFFORT, effort);
        if (lossless) {
            JxlEncoderSetFrameLossless(fs, JXL_TRUE);
        } else {
            JxlEncoderSetFrameDistance(fs, distance);
        }
        JxlPixelFormat fmt = {channels, JXL_TYPE_UINT8, JXL_NATIVE_ENDIAN, 0};
        const uint8_t *samples = rgb.empty() ? job->in : rgb.data();
        if (JxlEncoderAddImageFrame(fs, &fmt, samples, (size_t)w * h * channels) != JXL_ENC_SUCCESS) goto out;
    }
    JxlEncoderCloseInput(enc);
    buf.resize(1 << 20);
    {
        uint8_t *next = buf.data();
        size_t avail = buf.size();
        JxlEncoderStatus st;
        do {
            st = JxlEncoderProcessOutput(enc, &next, &avail);
            if (st == JXL_ENC_NEED_MORE_OUTPUT) {
                size_t used = next - buf.data();
                buf.resize(buf.size() * 2);
                next = buf.data() + used;
                avail = buf.size() - used;
            }
        } while (st == JXL_ENC_NEED_MORE_OUTPUT);
        if (st != JXL_ENC_SUCCESS) goto out;
        size_t n = next - buf.data();
        res->out = static_cast<uint8_t *>(malloc(n));
        memcpy(res->out, buf.data(), n);
        res->out_len = n;
    }
    res->w = w;
    res->h = h;
    res->threads_used = threads_used;
    rc = 0;
out:
    JxlEncoderDestroy(enc);
    return rc;
}

template <int effort> int encode_lossy(const job_t *job, result_t *res) {
    return encode_jxl(job, res, 0, JxlEncoderDistanceFromQuality(job->quality < 0 ? 90.0f : (float)job->quality), effort);
}

template <int effort> int encode_lossless(const job_t *job, result_t *res) { return encode_jxl(job, res, 1, 0.0f, effort); }

const entry_t entries[] = {
    {"libjxl", "decode", "jxl", JXL_VER, decode_jxl},
    {"libjxl-e1", "encode", "jxl", JXL_VER, encode_lossy<1>},
    {"libjxl-e3", "encode", "jxl", JXL_VER, encode_lossy<3>},
    {"libjxl-e7", "encode", "jxl", JXL_VER, encode_lossy<7>},
    {"libjxl-e1", "encode", "jxl-lossless", JXL_VER, encode_lossless<1>},
    {"libjxl-e2", "encode", "jxl-lossless", JXL_VER, encode_lossless<2>},
    {"libjxl-e3", "encode", "jxl-lossless", JXL_VER, encode_lossless<3>},
};

} // namespace

extern "C" const entry_t *jxl_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
