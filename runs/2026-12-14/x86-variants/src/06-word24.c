/* Program 06 with a 24-letter word: the NUL lands past glibc's 24 usable
 * bytes, in the next block's header. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
  const char *volatile word = "abcdefghijklmnopqrstuvwx";
  char *volatile copy = malloc(strlen(word));
  if (!copy)
    return 1;
  printf("copying %zu bytes into a %zu-byte buffer\n", strlen(word) + 1,
         strlen(word));
  fflush(stdout);
  strcpy(copy, word);
  printf("SURVIVED copy=%s\n", copy);
  free(copy);
  return 0;
}
