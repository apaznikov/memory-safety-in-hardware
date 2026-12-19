/* my-bug: a heap array of 8 ints, and a loop that writes one element too many. */
#include <stdio.h>
#include <stdlib.h>

int main(void) {
  int *scores = malloc(8 * sizeof(int)); /* scores[0] .. scores[7] */
  if (!scores)
    return 1;
  printf("EDU_READY:my-bug writing scores[0..8] into an array of 8\n");
  fflush(stdout);
  for (int i = 0; i <= 8; i++) /* <= is the bug: i == 8 is out of bounds */
    ((volatile int *)scores)[i] = 100;
  puts("EDU_SURVIVED:my-bug");
  free(scores);
  return 0;
}
