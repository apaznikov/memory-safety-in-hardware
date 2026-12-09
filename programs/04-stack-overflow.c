/* 04: stack buffer overflow. strcpy copies a name longer than the buffer. */
#include <stdio.h>
#include <string.h>

static void greet(const char *name) {
    char buf[16];
    strcpy(buf, name);                   /* no length check */
    printf("Hello, %s\n", buf);
}

int main(int argc, char **argv) {
    const char *name = argc > 1 ? argv[1] : "AAAAAAAAAAAAAAAAAAAAAAA";   /* 23 characters + NUL = 24 bytes */
    printf("EDU_READY:04-stack-overflow copying %zu bytes into a 16-byte buffer\n", strlen(name) + 1);
    fflush(stdout);
    greet(name);
    puts("EDU_SURVIVED:04-stack-overflow");
    return 0;
}
