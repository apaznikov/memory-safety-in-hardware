/* glibc: two blocks freed, then one malloc of their size: which one comes back */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile a = malloc(16);
  char *volatile b = malloc(16);
  free(a);
  free(b);
  char *volatile c = malloc(16);
  long d = c - b;
  printf("%ld\n", d);
  puts("SURVIVED");
  return 0;
}
