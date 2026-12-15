/* glibc: a store into a freed block's tcache link, then two mallocs of its size */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile p = malloc(16);
  char *volatile q = malloc(16);
  free(p);
  free(q);
  q[v(0)] = 'X';
  char *volatile x = malloc(16);
  char *volatile y = malloc(16);
  puts("SURVIVED");
  return 0;
}
