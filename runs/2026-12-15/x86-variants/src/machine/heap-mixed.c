/* ASan: blocks of 16 and 32 bytes; a store a[32] past a's redzone */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile a = malloc(16);
  char *volatile b = malloc(32);
  a[v(32)] = 'X';
  puts("SURVIVED");
  return 0;
}
