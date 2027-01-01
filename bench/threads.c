// threads STACK_KB THREADS FILE...: makes a thumbnail of every file, first one after the other, then in THREADS threads at
// once that have STACK_KB of stack each. Fails if a file gives another result there. A thread that needs more stack than it
// has ends the program with a signal.
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include "imagefast.h"

enum { ROOM = 1 << 22, WIDTH = 512, QUALITY = 80 };

struct file { const char *name; unsigned char *bytes; size_t len; unsigned long long want; };
static struct file *files;
static int count, threads;
static atomic_int calls, wrong, failed;

// A hash of the length and the bytes of the thumbnail, or 0 when the library gives none. JPEG and WebP take turns.
static unsigned long long thumbnail(int i, unsigned char *out) {
    uint32_t info[6];
    long long n = imagefast_transcode(files[i].bytes, files[i].len, WIDTH, 0, 0, i % 2, QUALITY, out, ROOM, info, 6);
    if (n <= 0) { failed++; return 0; }
    unsigned long long hash = 1469598103934665603ULL ^ (unsigned long long)n;
    for (long long k = 0; k < n; k++) hash = (hash ^ out[k]) * 1099511628211ULL;
    return hash;
}

// All files, each thread in an order of its own.
static void *work(void *number) {
    unsigned char *out = malloc(ROOM);
    for (int k = 0; k < count; k++) {
        int i = (k + (int)(long)number * count / threads) % count;
        calls++;
        if (thumbnail(i, out) != files[i].want) { wrong++; printf("differs: %s\n", files[i].name); }
    }
    free(out);
    return NULL;
}

int main(int argc, char **argv) {
    if (argc < 4) { fprintf(stderr, "usage: threads STACK_KB THREADS FILE...\n"); return 2; }
    size_t stack = strtoul(argv[1], NULL, 10) * 1024;
    threads = atoi(argv[2]);
    count = argc - 3;
    files = calloc(count, sizeof *files);
    pthread_t *all = calloc(threads, sizeof *all);
    unsigned char *out = malloc(ROOM);
    for (int i = 0; i < count; i++) {
        FILE *f = fopen(argv[i + 3], "rb");
        if (!f) { perror(argv[i + 3]); return 2; }
        fseek(f, 0, SEEK_END);
        files[i] = (struct file){argv[i + 3], malloc(ftell(f)), ftell(f), 0};
        rewind(f);
        if (fread(files[i].bytes, 1, files[i].len, f) != files[i].len) return 2;
        fclose(f);
        files[i].want = thumbnail(i, out);
        if (failed) { fprintf(stderr, "no thumbnail of %s\n", argv[i + 3]); return 1; }
    }
    pthread_attr_t small;
    pthread_attr_init(&small);
    if (pthread_attr_setstacksize(&small, stack)) { fprintf(stderr, "no thread can have that stack\n"); return 2; }
    for (long t = 0; t < threads; t++) if (pthread_create(&all[t], &small, work, (void *)t)) return 2;
    for (int t = 0; t < threads; t++) pthread_join(all[t], NULL);
    printf("%d calls in %d threads with %zu KB of stack, %d differ\n", (int)calls, threads, stack / 1024, (int)wrong);
    return wrong != 0 || failed != 0;
}
