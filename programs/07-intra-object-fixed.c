/* 07, fixed: copy at most what the field holds. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct user {
  char name[8];
  int is_admin;
};

int main(void) {
  struct user *volatile u = malloc(sizeof *u);
  if (!u)
    return 1;
  u->is_admin = 0;
  const char *input = "mallory!!";
  /* truncates to 7 characters + NUL */
  snprintf(u->name, sizeof u->name, "%s", input);
  printf("EDU_OK:07-intra-object-fixed name=%s is_admin=%d\n", u->name,
         u->is_admin);
  free(u);
  return 0;
}
