/* Program 05 with the allocation order swapped: b is allocated before a, so
 * b - a is negative and the index printed wraps around to nearly 2^64. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
  char *b = malloc(16);
  char *a = malloc(16);
  if (!a || !b)
    return 1;
  strcpy(b, "secret");
  size_t distance = (size_t)(b - a); /* how far b is from a */
  printf("EDU_READY:05-reversed writing a[%zu], which is b[0]\n", distance);
  fflush(stdout);
  ((volatile char *)a)[distance] = 'X'; /* out of a's bounds, inside b */
  printf("EDU_SURVIVED:05-reversed b is now \"%s\"\n", b);
  free(a);
  free(b);
  return 0;
}
