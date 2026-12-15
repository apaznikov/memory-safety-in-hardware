/* glibc: a store that writes the size field's own value back */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile a = malloc(16);
  char *volatile b = malloc(16);
  a[v(24)] = 33;
  free(a);
  free(b);
  puts("SURVIVED");
  return 0;
}
