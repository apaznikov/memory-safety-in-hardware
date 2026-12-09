/* 09: use after return. A function keeps the address of its local buffer after it has returned. */
#include <stdio.h>
#include <string.h>

static char *volatile saved;                         /* outlives the function below */

__attribute__((noinline)) static void remember(void) {
    char local[16];
    strcpy(local, "temporary");
    saved = local;                                   /* the address escapes the function */
}

__attribute__((noinline)) static void reuse_stack(void) {
    volatile char scratch[32];
    for (int i = 0; i < 32; i++) scratch[i] = (char)('a' + i % 26);   /* the next call reuses that stack */
}

int main(void) {
    remember();
    reuse_stack();
    printf("EDU_READY:09-use-after-return writing through a pointer to a finished function's buffer\n");
    fflush(stdout);
    saved[0] = 'X';                                  /* the buffer's function has returned */
    printf("EDU_SURVIVED:09-use-after-return\n");
    return 0;
}
