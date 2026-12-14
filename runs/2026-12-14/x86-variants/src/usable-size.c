/* How many bytes glibc really hands out for small requests, and how far apart
 * two consecutive 16-byte blocks are. */
#include <malloc.h>
#include <stdio.h>
#include <stdlib.h>

int main(void) {
  size_t sizes[] = {10, 12, 16, 24, 25};
  for (int i = 0; i < 5; i++) {
    void *p = malloc(sizes[i]);
    printf("malloc(%zu): %zu usable bytes\n", sizes[i], malloc_usable_size(p));
  }
  char *a = malloc(16);
  char *b = malloc(16);
  printf("two malloc(16) blocks are %td bytes apart\n", b - a);
  return 0;
}
