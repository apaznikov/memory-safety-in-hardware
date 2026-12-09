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
    struct account *alias = a;           /* a second pointer to the same object */
    free(a);                             /* the object's lifetime ends here */
    struct account *b = malloc(sizeof *b);   /* the allocator may hand the same memory out again */
    if (!b) return 1;
    b->balance = 0;
    puts("EDU_READY:02-use-after-free writing through the stale pointer");
    fflush(stdout);
    ((volatile struct account *)alias)->balance = 1000000;   /* use after free */
    printf("EDU_SURVIVED:02-use-after-free new object's balance=%ld\n", b->balance);
    free(b);
    return 0;
}
