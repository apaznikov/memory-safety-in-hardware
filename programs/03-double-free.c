/* 03: double free. Two owners of one object both free it. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    char *p = malloc(32);
    if (!p) return 1;
    strcpy(p, "session token");
    char *volatile owner2 = p;           /* a second owner (volatile: keep the optimizer from removing the heap calls) */
    printf("using %s\n", p);
    free(p);                             /* owner 1 frees */
    puts("EDU_READY:03-double-free freeing the same pointer again");
    fflush(stdout);
    free(owner2);                        /* owner 2 frees: double free */
    puts("EDU_SURVIVED:03-double-free");
    return 0;
}
