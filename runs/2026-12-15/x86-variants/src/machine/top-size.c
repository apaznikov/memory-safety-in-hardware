/* glibc: a store into the size field of the heap's top chunk, then a malloc */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile p = malloc(16);
  p[v(27)] = 'X';
  char *volatile q = malloc(16);
  puts("SURVIVED");
  return 0;
}
