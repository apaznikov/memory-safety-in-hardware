/* 02: use after free. A pointer kept after free() is used again. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct account { char owner[16]; long balance; };

int main(void) {
    struct account *a = malloc(sizeof *a);
    if (!a) return 1;
    strcpy(a->owner, "alice");
    a->balance = 100;
    struct account *volatile alias = a;  /* a second pointer to the same object (volatile: keep the heap calls) */
    free(a);                             /* the object's lifetime ends here */
    struct account *volatile b = malloc(sizeof *b);   /* the allocator may hand the same memory out again */
    if (!b) return 1;
    strcpy(b->owner, "bob");
    b->balance = 0;
    printf("EDU_READY:02-use-after-free new object at the %s address; writing through the stale pointer\n",
           (void *)b == (void *)alias ? "same" : "a different");
    fflush(stdout);
    alias->balance = 1000000;            /* use after free */
    printf("EDU_SURVIVED:02-use-after-free %s's balance=%ld\n", b->owner, b->balance);
    free(b);
    return 0;
}
