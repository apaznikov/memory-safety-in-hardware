/* Three double frees glibc treats differently:
 *   1: free(p); free(q); free(p)            the pattern program 03 has
 *   2: free(p); x = malloc(32); free(p)     the memory was handed out again
 *   3: the tcache bin full, then pattern 1  */
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
  int v = argc > 1 ? atoi(argv[1]) : 1;
  char *volatile p = malloc(32);
  char *volatile q = malloc(32);
  if (v == 1) {
    free(p);
    free(q);
    free(p);
  } else if (v == 2) {
    free(p);
    char *volatile x = malloc(32);
    printf("the new object is at the freed address: %s\n",
           x == p ? "yes" : "no");
    free(p);
  } else if (v == 3) {
    char *volatile f[7];
    for (int i = 0; i < 7; i++)
      f[i] = malloc(32);
    for (int i = 0; i < 7; i++)
      free(f[i]);
    free(p);
    free(q);
    free(p);
  }
  puts("SURVIVED");
  return 0;
}
