/* 04, fixed: copy at most what fits. */
#include <stdio.h>
#include <string.h>

static void greet(const char *name) {
    char buf[16];
    snprintf(buf, sizeof buf, "%s", name);   /* truncates instead of overflowing */
    printf("Hello, %s\n", buf);
}

int main(int argc, char **argv) {
    const char *name = argc > 1 ? argv[1] : "AAAAAAAAAAAAAAAAAAAAAAA";
    greet(name);
    puts("EDU_OK:04-stack-overflow-fixed");
    return 0;
}
