/* refc: the C and C++ libraries behind the command line of pix/harness/harness.blood. */
#include <errno.h>
#include <libproc.h>
#include <mach/mach_time.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <unistd.h>

#include "refc.h"

static mach_timebase_info_data_t tb;

static uint64_t now_ns(void) { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW); }

static void sample(uint64_t *cpu_ns, uint64_t *cyc, uint64_t *ins) {
    struct rusage_info_v6 ri;
    memset(&ri, 0, sizeof ri);
    if (proc_pid_rusage(getpid(), RUSAGE_INFO_V6, (rusage_info_t *)&ri) != 0) {
        *cpu_ns = *cyc = *ins = 0;
        return;
    }
    uint64_t ticks = ri.ri_user_time + ri.ri_system_time;
    *cpu_ns = ticks / tb.denom * tb.numer + (ticks % tb.denom) * tb.numer / tb.denom;
    *cyc = ri.ri_cycles;
    *ins = ri.ri_instructions;
}

static uint64_t fnv1a64(const uint8_t *p, size_t n) {
    uint64_t h = 14695981039346656037ULL;
    for (size_t i = 0; i < n; i++) {
        h ^= p[i];
        h *= 1099511628211ULL;
    }
    return h;
}

static int cmp_u64(const void *a, const void *b) {
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return x < y ? -1 : x > y;
}

static void usage(void) {
    fprintf(stderr,
            "usage: refc list\n"
            "       refc <lib> decode <file> [--want N] [--budget MS] [--threads T] [--dump out.rgba]\n"
            "       refc <lib> encode <format> <in.rgba> <w> <h> [--quality Q] [--budget MS] [--threads T] [--dump out]\n"
            "       refc <lib> resize <in.rgba> <w> <h> <tw> <th> [--filter F] [--budget MS] [--threads T] [--dump out.rgba]\n"
            "       refc <lib> thumb <file> <width> [--to jpeg|webp|png] [--quality Q] [--budget MS] [--threads T] [--dump out]\n");
    exit(2);
}

static const entry_t *g_all[128];
static size_t g_count;

static void collect(void) {
    const entry_t *(*getters[])(size_t *) = {jpeg_entries, png_entries, wuffs_entries, webp_entries,
                                             raw_entries, tiff_gif_entries, resize_entries,
                                             imageio_entries, coreimage_entries, best_entries, jxl_entries,
                                             avif_heif_entries, single_entries};
    for (size_t g = 0; g < sizeof getters / sizeof getters[0]; g++) {
        size_t n = 0;
        const entry_t *t = getters[g](&n);
        for (size_t i = 0; i < n; i++) {
            if (g_count == sizeof g_all / sizeof g_all[0]) abort();
            g_all[g_count++] = &t[i];
        }
    }
}

static int is_opt(const char *s) { return s[0] == '-' && s[1] == '-'; }

int main(int argc, char **argv) {
    mach_timebase_info(&tb);
    collect();

    if (argc == 2 && strcmp(argv[1], "list") == 0) {
        for (size_t i = 0; i < g_count; i++)
            printf("%s %s %s\n", g_all[i]->lib, g_all[i]->op, g_all[i]->fmt ? g_all[i]->fmt : "rgba");
        return 0;
    }
    if (argc < 4) usage();
    const char *lib = argv[1], *op = argv[2];

    job_t job = {0};
    job.quality = -1;
    job.threads = 1;
    job.filter = "bicubic";
    job.to = "jpeg";
    job.op = op;
    double budget_ms = 700.0;
    const char *dump = NULL;
    const char *pos[8];
    int npos = 0;

    for (int i = 3; i < argc; i++) {
        if (is_opt(argv[i])) {
            if (i + 1 >= argc) usage();
            const char *k = argv[i], *v = argv[++i];
            if (!strcmp(k, "--want")) job.want = atoi(v);
            else if (!strcmp(k, "--budget")) budget_ms = atof(v);
            else if (!strcmp(k, "--threads")) job.threads = atoi(v);
            else if (!strcmp(k, "--dump")) dump = v;
            else if (!strcmp(k, "--quality")) job.quality = atoi(v);
            else if (!strcmp(k, "--filter")) job.filter = v;
            else if (!strcmp(k, "--to")) job.to = v;
            else usage();
        } else if (npos < 8) {
            pos[npos++] = argv[i];
        } else usage();
    }

    if (!strcmp(op, "decode")) {
        if (npos != 1) usage();
        job.file = pos[0];
    } else if (!strcmp(op, "encode")) {
        if (npos != 4) usage();
        job.fmt = pos[0];
        job.file = pos[1];
        job.in_w = atoi(pos[2]);
        job.in_h = atoi(pos[3]);
    } else if (!strcmp(op, "resize")) {
        if (npos != 5) usage();
        job.file = pos[0];
        job.in_w = atoi(pos[1]);
        job.in_h = atoi(pos[2]);
        job.tw = atoi(pos[3]);
        job.th = atoi(pos[4]);
    } else if (!strcmp(op, "thumb")) {
        if (npos != 2) usage();
        job.file = pos[0];
        job.width = atoi(pos[1]);
    } else {
        usage();
    }

    /* Pick the table entry. Encode also matches on the target format. */
    const entry_t *ent = NULL;
    for (size_t i = 0; i < g_count && !ent; i++) {
        const entry_t *e = g_all[i];
        if (strcmp(e->lib, lib) || strcmp(e->op, op)) continue;
        if (!strcmp(op, "encode") && (!e->fmt || strcmp(e->fmt, job.fmt))) continue;
        ent = e;
    }
    if (!ent) {
        fprintf(stderr, "refc: %s does not support %s", lib, op);
        if (!strcmp(op, "encode")) fprintf(stderr, " %s", job.fmt);
        fprintf(stderr, "\n");
        return 3;
    }

    uint8_t *inbuf = NULL;
    size_t inlen = 0;
    if (refc_read_file(job.file, &inbuf, &inlen) != 0) {
        fprintf(stderr, "refc: cannot read %s: %s\n", job.file, strerror(errno));
        return 4;
    }
    job.in = inbuf;
    job.in_len = inlen;
    if (!strcmp(op, "encode") || !strcmp(op, "resize")) {
        if (inlen != (size_t)job.in_w * job.in_h * 4) {
            fprintf(stderr, "refc: %s is %zu bytes, expected %d x %d RGBA\n", job.file, inlen, job.in_w, job.in_h);
            return 4;
        }
    }

    /* Warm-up: untimed, kept for the hash and the dump. */
    result_t warm = {0};
    int rc = ent->fn(&job, &warm);
    if (rc != 0) {
        fprintf(stderr, "refc: %s %s failed (%d) on %s\n", lib, op, rc, job.file);
        return rc == REFC_UNSUPPORTED ? 5 : 6;
    }
    if (dump && refc_write_file(dump, warm.out, warm.out_len) != 0) {
        fprintf(stderr, "refc: cannot write %s\n", dump);
        return 7;
    }
    uint64_t hash = fnv1a64(warm.out, warm.out_len);
    free(warm.out);

    /* Timed loop: at least 5 iterations and the whole budget. */
    uint64_t budget_ns = (uint64_t)(budget_ms * 1e6);
    size_t cap = 1024, iters = 0;
    uint64_t *walls = malloc(cap * sizeof *walls);
    uint64_t best_cpu = UINT64_MAX, best_cyc = UINT64_MAX, best_ins = UINT64_MAX;
    uint64_t start = now_ns();
    while (1) {
        uint64_t c0, y0, i0, c1, y1, i1;
        sample(&c0, &y0, &i0);
        uint64_t t0 = now_ns();
        result_t r = {0};
        rc = ent->fn(&job, &r);
        uint64_t t1 = now_ns();
        sample(&c1, &y1, &i1);
        if (rc != 0) {
            fprintf(stderr, "refc: iteration %zu failed (%d)\n", iters, rc);
            return 6;
        }
        free(r.out);
        if (iters == cap) {
            cap *= 2;
            walls = realloc(walls, cap * sizeof *walls);
        }
        walls[iters++] = t1 - t0;
        if (c1 - c0 < best_cpu) best_cpu = c1 - c0;
        if (y1 - y0 < best_cyc) best_cyc = y1 - y0;
        if (i1 - i0 < best_ins) best_ins = i1 - i0;
        if (iters >= 5 && now_ns() - start >= budget_ns) break;
        if (iters >= 100000) break;
    }
    qsort(walls, iters, sizeof *walls, cmp_u64);
    uint64_t best = walls[0], median = walls[iters / 2];
    free(walls);

    int threads = warm.threads_used > 0 ? warm.threads_used : job.threads;
    printf("{\"tool\":\"refc\",\"lib\":\"%s\",\"version\":\"%s\",\"op\":\"%s\",\"file\":\"%s\","
           "\"w\":%d,\"h\":%d,\"iters\":%zu,\"best_ns\":%llu,\"median_ns\":%llu,\"cpu_ns\":%llu,"
           "\"cycles\":%llu,\"instructions\":%llu,\"threads\":%d,\"bytes_out\":%zu,\"hash\":\"%016llx\"}\n",
           lib, ent->version, op, job.file, warm.w, warm.h, iters, (unsigned long long)best,
           (unsigned long long)median, (unsigned long long)best_cpu, (unsigned long long)best_cyc,
           (unsigned long long)best_ins, threads, warm.out_len, (unsigned long long)hash);
    free(inbuf);
    return 0;
}
