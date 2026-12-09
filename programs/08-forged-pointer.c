/* 08: a forged pointer. The program turns a pointer into a plain integer and back, then writes through it.
 * The integer has the right address, but an integer is not a capability. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    char *secret = malloc(16);
    if (!secret) return 1;
    strcpy(secret, "secret");
    volatile uintptr_t addr = (uintptr_t)secret;     /* just the address, as a number */
    char *forged = (char *)addr;                     /* a pointer made from the number */
    printf("EDU_READY:08-forged-pointer writing through a pointer rebuilt from an integer\n");
    fflush(stdout);
    *(volatile char *)forged = 'X';                  /* use the forged pointer */
    printf("EDU_SURVIVED:08-forged-pointer secret is now \"%s\"\n", secret);
    free(secret);
    return 0;
}
