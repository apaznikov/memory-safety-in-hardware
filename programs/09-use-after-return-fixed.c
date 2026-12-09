/* 09, fixed: the caller owns the buffer, so it lives as long as the caller needs it. */
#include <stdio.h>
#include <string.h>

__attribute__((noinline)) static void remember(char *out, size_t n) {
    snprintf(out, n, "%s", "temporary");
}

int main(void) {
    char buf[16];
    remember(buf, sizeof buf);
    buf[0] = 'X';
    printf("EDU_OK:09-use-after-return-fixed buf=%s\n", buf);
    return 0;
}
