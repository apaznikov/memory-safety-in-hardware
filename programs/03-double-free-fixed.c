/* 03, fixed: exactly one owner frees, and every copy is cleared. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    char *p = malloc(32);
    if (!p) return 1;
    strcpy(p, "session token");
    char *volatile owner2 = p;
    printf("using %s\n", p);
    free(p);
    p = NULL;
    owner2 = NULL;                       /* the second owner gives up its copy */
    free(owner2);                        /* free(NULL) does nothing */
    puts("EDU_OK:03-double-free-fixed");
    return 0;
}
