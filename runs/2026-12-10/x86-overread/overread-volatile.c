/* Exercise 3's program on x86-64 (not run on Capstone): a one-byte read past a 16-byte buffer. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    char *volatile p = malloc(16);
    if (!p) return 1;
    memset(p, 'A', 16);
    printf("EDU_READY:10-over-read reading p[16]\n");
    fflush(stdout);
    char c = p[16];                 /* one byte past the end: a read */
    printf("EDU_SURVIVED:10-over-read c=%d\n", c);
    free(p);
    return 0;
}
