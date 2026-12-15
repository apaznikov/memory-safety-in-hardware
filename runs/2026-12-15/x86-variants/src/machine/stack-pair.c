/* ASan: two local arrays of n bytes are b - a apart; a store a[b - a] lands on b[0]. args: 1 4 5 8 16 17 24 32 40 48 64 80 96 100 128 */
#include <stdio.h>
#include <stdlib.h>
#define PAIR(N)                                                                \
  __attribute__((noinline)) static void pair##N(void) {                      \
    volatile char a[N];                                                        \
    volatile char b[N];                                                        \
    long d = (char *)b - (char *)a;                                            \
    printf("%ld\n", d);                                                        \
    a[d] = 'X';                                                                \
  }
PAIR(1)
PAIR(4)
PAIR(5)
PAIR(8)
PAIR(16)
PAIR(17)
PAIR(24)
PAIR(32)
PAIR(40)
PAIR(48)
PAIR(64)
PAIR(80)
PAIR(96)
PAIR(100)
PAIR(128)
int main(int argc, char **argv) {
  switch (argc > 1 ? atoi(argv[1]) : 16) {
  case 1: pair1(); break;
  case 4: pair4(); break;
  case 5: pair5(); break;
  case 8: pair8(); break;
  case 16: pair16(); break;
  case 17: pair17(); break;
  case 24: pair24(); break;
  case 32: pair32(); break;
  case 40: pair40(); break;
  case 48: pair48(); break;
  case 64: pair64(); break;
  case 80: pair80(); break;
  case 96: pair96(); break;
  case 100: pair100(); break;
  case 128: pair128(); break;
  }
  puts("SURVIVED");
  return 0;
}
