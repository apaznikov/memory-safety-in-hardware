/* 06: off by one. The buffer is sized with strlen(), which does not count the terminating NUL byte. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    const char *volatile word = "capability";        /* 10 characters (volatile: keep the strcpy call) */
    char *volatile copy = malloc(strlen(word));      /* 10 bytes: one too few for the string and its NUL */
    if (!copy) return 1;
    printf("EDU_READY:06-off-by-one copying %zu bytes into a %zu-byte buffer\n", strlen(word) + 1, strlen(word));
    fflush(stdout);
    strcpy(copy, word);                              /* the NUL lands one byte past the end */
    printf("EDU_SURVIVED:06-off-by-one copy=%s\n", copy);
    free(copy);
    return 0;
}
