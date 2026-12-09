/* 06, fixed: leave room for the terminating NUL. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    const char *volatile word = "capability";
    char *volatile copy = malloc(strlen(word) + 1);  /* + 1 for the NUL */
    if (!copy) return 1;
    strcpy(copy, word);
    printf("EDU_OK:06-off-by-one-fixed copy=%s\n", copy);
    free(copy);
    return 0;
}
