/* a store one byte before the second local array */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long v(long x) { volatile long y = x; return y; } /* an index the compiler cannot see */
int main(int argc, char **argv) { int n = argc > 1 ? atoi(argv[1]) : 16; (void)n;
  volatile char a[16]; char *volatile pa = (char *)a; (void)pa;
  volatile char b[16]; char *volatile pb = (char *)b; (void)pb;
  pb[v(-1)] = 'X';
  puts("SURVIVED");
  return 0;
}
