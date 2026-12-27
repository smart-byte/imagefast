// try.cpp: FILE.. through all_transcode, to JPEG at 512 px, the first one to every format. Writes into the folder OUT, if it is set.
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
extern "C" size_t all_transcode(const uint8_t *, size_t, uint32_t, int, int, int, uint8_t **);
int main(int argc, char **argv) {
    const char *names[] = {"jpg", "webp", "lossless.webp", "png", "gif", "bmp", "qoi", "pnm", "tga", "avif", "jxl", "lossless.jxl"};
    const char *folder = getenv("OUT");
    int bad = 0, read = 0;
    for (int a = 1; a < argc; a++) {
        FILE *f = fopen(argv[a], "rb");
        if (!f) return 1;
        fseek(f, 0, SEEK_END);
        std::vector<uint8_t> in(ftell(f));
        rewind(f);
        fread(in.data(), 1, in.size(), f);
        fclose(f);
        for (int to = 0; to < (a == 1 ? 12 : 1); to++) {
            uint8_t *out = nullptr;
            const size_t n = all_transcode(in.data(), in.size(), 512, 0, to, 80, &out);
            const char *slash = strrchr(argv[a], '/');
            printf("%s %s -> %s %zu bytes\n", n ? "ok " : "BAD", slash ? slash + 1 : argv[a], names[to], n);
            bad += !n;
            read += n && !to;
            if (n && folder) { FILE *o = fopen((std::string(folder) + "/" + std::to_string(a) + "." + names[to]).c_str(), "wb"); fwrite(out, 1, n, o); fclose(o); }
            free(out);
        }
    }
    printf("%d of %d files read\n", read, argc - 1);
    return bad != 0;
}
