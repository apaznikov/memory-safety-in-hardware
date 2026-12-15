/* ASan: two blocks of n bytes are b - a apart; a store a[b - a] lands on b[0]. args: 16 24 32 40 48 49 64 96 100 128 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  char *volatile a = malloc(n);
  char *volatile b = malloc(n);
  long d = b - a;
  printf("%ld\n", d);
  a[d] = 'X';
  puts("SURVIVED");
  return 0;
}
