/* 03: off by one. The buffer is sized with strlen(), which does not count
 * the terminating NUL byte. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
  /* 10 characters (volatile: keep the strcpy call) */
  const char *volatile word = "capability";
  /* 10 bytes: one too few for the string and its NUL */
  char *volatile copy = malloc(strlen(word));
  if (!copy)
    return 1;
  printf("EDU_READY:03-off-by-one copying %zu bytes into a %zu-byte buffer\n",
         strlen(word) + 1, strlen(word));
  fflush(stdout);
  strcpy(copy, word); /* the NUL lands one byte past the end */
  printf("EDU_SURVIVED:03-off-by-one copy=%s\n", copy);
  free(copy);
  return 0;
}
