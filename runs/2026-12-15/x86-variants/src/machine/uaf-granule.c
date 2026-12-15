/* a store into the freed block's last granule, past its 10 bytes */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile p = malloc(10);
  free(p);
  p[v(12)] = 'X';
  puts("SURVIVED");
  return 0;
}
