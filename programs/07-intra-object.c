/* 07: an overflow INSIDE one object. The name field overflows into the next field of the same struct.
 * The pointer's bounds cover the whole struct, so every byte written is inside them. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct user { char name[8]; int is_admin; };

int main(void) {
    struct user *volatile u = malloc(sizeof *u);
    if (!u) return 1;
    u->is_admin = 0;
    const char *volatile input = "mallory!!";        /* 9 characters + NUL = 10 bytes for an 8-byte field */
    printf("EDU_READY:07-intra-object copying %zu bytes into an 8-byte field; is_admin=%d\n",
           strlen(input) + 1, u->is_admin);
    fflush(stdout);
    strcpy(u->name, input);                          /* the last 2 bytes land in is_admin */
    printf("EDU_SURVIVED:07-intra-object is_admin=%d\n", u->is_admin);
    free(u);
    return 0;
}
