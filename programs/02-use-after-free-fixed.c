/* 02, fixed: finish using the object before freeing it, and drop the pointer. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct account { char owner[16]; long balance; };

int main(void) {
    struct account *a = malloc(sizeof *a);
    if (!a) return 1;
    strcpy(a->owner, "alice");
    a->balance = 100;
    a->balance += 50;
    free(a);
    a = NULL;
    struct account *b = malloc(sizeof *b);
    if (!b) return 1;
    b->balance = 0;
    printf("EDU_OK:02-use-after-free-fixed balance=%ld\n", b->balance);
    free(b);
    return 0;
}
