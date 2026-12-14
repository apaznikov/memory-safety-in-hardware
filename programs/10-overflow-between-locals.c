/* 10: an overflow from one local array into the next, the stack version of
 * program 04. Neither array's address is passed to any function, which is
 * the question Chapter 2 asks: is a local array narrowed even when its
 * address never leaves its function? */
#include <stdio.h>

int main(void) {
  volatile char a[16];
  volatile char b[16];
  for (int i = 0; i < 16; i++)
    b[i] = 's';
  /* how far b is from a (volatile: not folded into a constant index) */
  volatile size_t distance = (size_t)(b - a);
  printf("EDU_READY:10-overflow-between-locals writing a[%zu], which is b[0]\n",
         (size_t)distance);
  fflush(stdout);
  a[distance] = 'X'; /* out of a's bounds, inside b */
  printf("EDU_SURVIVED:10-overflow-between-locals b[0] is now '%c'\n", b[0]);
  return 0;
}
