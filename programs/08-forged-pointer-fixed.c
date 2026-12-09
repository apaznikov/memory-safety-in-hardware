/* 08, fixed: keep using the pointer itself; never rebuild a pointer from an integer. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    char *volatile secret = malloc(16);
    if (!secret) return 1;
    strcpy(secret, "secret");
    char *alias = secret;                            /* copying a pointer keeps it a capability */
    alias[0] = 'S';
    printf("EDU_OK:08-forged-pointer-fixed secret is now \"%s\"\n", secret);
    free(secret);
    return 0;
}
