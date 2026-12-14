/* Program 04's gap: write a[i] for one index i between a's end and b's start,
 * then free both blocks. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  char *a = malloc(16);
  char *b = malloc(16);
  if (!a || !b || argc < 2)
    return 1;
  strcpy(b, "secret");
  size_t i = (size_t)atoi(argv[1]);
  ((volatile char *)a)[i] = 'X';
  printf("a[%zu] written (b - a = %td), b is \"%s\"\n", i, b - a, b);
  fflush(stdout);
  free(a);
  free(b);
  puts("SURVIVED");
  return 0;
}
