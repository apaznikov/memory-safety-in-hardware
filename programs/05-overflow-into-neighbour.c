/* 05: an overflow that lands inside a neighbouring object.
 * The index jumps from buffer a straight into buffer b, skipping any guard bytes between them.
 * The address written is valid memory (it belongs to b), so a checker that asks "is this address
 * allocated?" sees nothing wrong. A pointer that carries a's bounds still refuses it. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    char *a = malloc(16);
    char *b = malloc(16);
    if (!a || !b) return 1;
    strcpy(b, "secret");
    size_t distance = (size_t)(b - a);   /* how far b is from a */
    printf("EDU_READY:05-overflow-into-neighbour writing a[%zu], which is b[0]\n", distance);
    fflush(stdout);
    ((volatile char *)a)[distance] = 'X';                          /* out of a's bounds, inside b */
    printf("EDU_SURVIVED:05-overflow-into-neighbour b is now \"%s\"\n", b);
    free(a);
    free(b);
    return 0;
}
