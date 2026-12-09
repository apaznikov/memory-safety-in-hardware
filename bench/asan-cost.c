/* How much do AddressSanitizer's software checks cost? Two loops over a large buffer, timed inside the program.
 *   sum:  read every int of a 64 MiB array and add it up
 *   fill: write every byte of a 64 MiB buffer (the loop of program 01, scaled up)
 * Prints one line per loop: "<loop> ns_per_element=<x>" (best of 5 passes). */
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

#define N (16u * 1024 * 1024)

static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e9 + t.tv_nsec; }

int main(void) {
    int *a = malloc(N * sizeof *a);
    volatile unsigned char *b = malloc(4 * N);
    if (!a || !b) return 1;
    for (unsigned i = 0; i < N; i++) a[i] = (int)(i * 2654435761u);
    double best_sum = 1e30, best_fill = 1e30; long long keep = 0;
    for (int pass = 0; pass < 5; pass++) {
        double t0 = now(); long long s = 0;
        for (unsigned i = 0; i < N; i++) s += a[i];
        double t1 = now();
        for (unsigned i = 0; i < 4 * N; i++) b[i] = (unsigned char)i;
        double t2 = now();
        keep += s;
        if (t1 - t0 < best_sum) best_sum = t1 - t0;
        if (t2 - t1 < best_fill) best_fill = t2 - t1;
    }
    printf("sum ns_per_element=%.4f\nfill ns_per_element=%.4f\nchecksum=%lld\n", best_sum / N, best_fill / (4.0 * N), keep);
    free(a); free((void *)b);
    return 0;
}
