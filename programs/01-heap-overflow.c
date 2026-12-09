/* 01: heap buffer overflow. A 16-byte buffer gets one byte too many. */
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    size_t n = argc > 1 ? (size_t)atoi(argv[1]) : 17;   /* how many bytes to write */
    char *buf = malloc(16);
    if (!buf) return 1;
    printf("EDU_READY:01-heap-overflow writing %zu bytes into a 16-byte buffer\n", n);
    fflush(stdout);
    for (size_t i = 0; i < n; i++)
        ((volatile char *)buf)[i] = 'A';                 /* i == 16 is out of bounds */
    puts("EDU_SURVIVED:01-heap-overflow");
    free(buf);
    return 0;
}
