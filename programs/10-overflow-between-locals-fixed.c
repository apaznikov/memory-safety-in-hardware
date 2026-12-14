/* 10, fixed: write to b through b itself. */
#include <stdio.h>

int main(void) {
  volatile char a[16];
  volatile char b[16];
  for (int i = 0; i < 16; i++) {
    a[i] = 'a';
    b[i] = 's';
  }
  b[0] = 'X';
  printf("EDU_OK:10-overflow-between-locals-fixed b[0] is now '%c'\n", b[0]);
  return 0;
}
