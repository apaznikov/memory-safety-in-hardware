/* 01, fixed: write only what was allocated. */
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    size_t n = 16;
    char *buf = malloc(n);
    if (!buf) return 1;
    for (size_t i = 0; i < n; i++)
        ((volatile char *)buf)[i] = 'A';
    puts("EDU_OK:01-heap-overflow-fixed");
    free(buf);
    return 0;
}
