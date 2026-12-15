#!/bin/sh
# x86-64 only: C twins of the capability machine's model programs, for the rules machine.html states and the build's
# gate checks (site-src/machine_model.py, VARIANTS). In src/machine/<name>.c the model's line k is the C file's line
# k + 6 (stack-pair excepted: one function per size). A file whose first line names "args:" runs once per argument.
# Nothing here ran on Capstone. From the repository root: sh runs/2026-12-15/x86-variants/machine.sh <scratch-dir>
set -u
D=runs/2026-12-15/x86-variants; BIN=${1:?scratch dir}; O=$D/out; mkdir -p "$BIN" "$O"
clean() { sed -e 's/==[0-9][0-9]*==/==PID==/g' -e "s#$(pwd)/##g" -e "s#$BIN/##g" -e 's/0x[0-9a-f]\{8,\}/0x…/g'; }
run() {  # run <name> <binary> [args]
  n=$1; shift
  { "$@" 2>&1; echo "EXIT_STATUS:$?"; } | clean > "$O/$n.txt"
  printf '%s\t%s\n' "$n" "$(grep -E 'SURVIVED|ERROR: AddressSanitizer|SUMMARY|malloc\(\)|free\(\)|corrupt|EXIT_STATUS' "$O/$n.txt" | head -2 | tr '\n' ' ' | cut -c1-160)" >> "$D/machine-summary.tsv"
}
: > "$D/machine-summary.tsv"
export ASAN_OPTIONS=detect_leaks=0
for src in "$D"/src/machine/*.c; do
  p=$(basename "$src" .c)
  clang -O2 -g -o "$BIN/$p.clang" "$src" 2>/dev/null
  clang -O2 -g -fsanitize=address -o "$BIN/$p.asan" "$src" 2>/dev/null
  args=$(head -1 "$src" | sed -n 's/.*args: \([0-9 ]*\).*/\1/p')
  if [ -z "$args" ]; then
    run "machine.$p.clang" "$BIN/$p.clang"; run "machine.$p.asan" "$BIN/$p.asan"
  else
    for a in $args; do run "machine.$p.$a.clang" "$BIN/$p.clang" "$a"; run "machine.$p.$a.asan" "$BIN/$p.asan" "$a"; done
  fi
done
