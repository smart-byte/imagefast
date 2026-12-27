// fpng (richgel999/fpng, main snapshot 2026-12-24): fast RGBA8 PNG encoder.
// Built with -O3; fpng's SIMD paths are x86 SSE4.1 only, so arm64 runs its scalar code.
#include <cstdint>
#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <vector>

#include "fpng.h"

extern "C" int refc_fpng_encode(const uint8_t *rgba, int w, int h, uint8_t **out, size_t *out_len) {
    static bool inited = false;
    if (!inited) {
        fpng::fpng_init();
        inited = true;
    }
    std::vector<uint8_t> buf;
    buf.reserve((size_t)w * h * 4 + 4096);
    if (!fpng::fpng_encode_image_to_memory(rgba, (uint32_t)w, (uint32_t)h, 4, buf, 0)) return 6;
    uint8_t *p = static_cast<uint8_t *>(malloc(buf.size()));
    if (!p) return 6;
    memcpy(p, buf.data(), buf.size());
    *out = p;
    *out_len = buf.size();
    return 0;
}
