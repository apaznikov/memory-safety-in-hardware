#!/bin/sh
# x86-64 only: the course's programs built and run under the configurations a reader might use instead of the
# recorded one (clang 18 -O2, no stack protector, no _FORTIFY_SOURCE, ASan with default options), plus a few
# variants that answer questions the pages raise. Nothing here ran on Capstone.
# From the repository root: sh runs/2026-12-15/x86-variants/run.sh <scratch-dir>
set -u
D=runs/2026-12-15/x86-variants; BIN=${1:?scratch dir}; O=$D/out; mkdir -p "$BIN" "$O"
clean() { sed -e 's/==[0-9][0-9]*==/==PID==/g' -e "s#$(pwd)/##g" -e "s#$BIN/##g" -e 's/0x[0-9a-f]\{8,\}/0x…/g'; }
run() {  # run <name> <binary> [args]; ASAN_OPTIONS comes from the environment
  n=$1; shift
  { "$@" 2>&1; echo "EXIT_STATUS:$?"; } | clean > "$O/$n.txt"
  printf '%s\t%s\n' "$n" "$(grep -E 'EDU_SURVIVED|SURVIVED|ERROR: AddressSanitizer|detected|corruption|invalid|abort|EXIT_STATUS' "$O/$n.txt" | head -2 | tr '\n' ' ' | cut -c1-160)" >> "$D/summary.tsv"
}
export ASAN_OPTIONS=detect_leaks=0
# 5. the memory scenes' arguments (Chapter 1): the recorded builds (clang 18 -O2, plain and -fsanitize=address, as
#    runs/2026-12-15/x86.sh builds them) run over each scene's whole range: 01 with n = 1..40 bytes, 02 with a name of
#    0..47 letters 'A', and 04-gap (section 3) with every index 0..47. "run.sh <scratch> scene-args" reruns only
#    this section and replaces its lines in summary.tsv.
scene_args() {
  # its own lines out of summary.tsv first (the others keep their order), so a rerun replaces them instead of
  # appending a second copy; section 3's 04-gap.a16..a31 stay
  t=$(printf '\t')
  grep -v -E "^(01-heap-overflow\.(clang|asan)\.n[0-9]+|02-stack-overflow\.(clang|asan)\.len[0-9]+|04-gap\.asan\.a[0-9]+|04-gap\.a([0-9]|1[0-5]|3[2-9]|4[0-7]))$t" \
    "$D/summary.tsv" > "$D/summary.tsv.tmp" || true
  mv "$D/summary.tsv.tmp" "$D/summary.tsv"
  for m in clang asan; do
    f=$([ $m = asan ] && echo -fsanitize=address)
    clang -O2 -g $f -o "$BIN/01.$m" programs/01-heap-overflow.c
    clang -O2 -g $f -o "$BIN/02.$m" programs/02-stack-overflow.c
    clang -O2 -g $f -o "$BIN/04-gap.$m" "$D/src/04-gap.c"
    c=1; while [ $c -le 40 ]; do run "01-heap-overflow.$m.n$c" "$BIN/01.$m" "$c"; c=$((c + 1)); done  # run() sets n
    l=0; while [ $l -le 47 ]; do
      run "02-stack-overflow.$m.len$l" "$BIN/02.$m" "$(printf "%${l}s" '' | tr ' ' A)"; l=$((l + 1)); done
    i=0; while [ $i -le 47 ]; do
      # x86-64 keeps section 3's names (04-gap.a16..a31 are already there)
      case "$m.$i" in clang.1[6-9]|clang.2[0-9]|clang.3[01]) ;; clang.*) run "04-gap.a$i" "$BIN/04-gap.$m" "$i";;
        *) run "04-gap.asan.a$i" "$BIN/04-gap.$m" "$i";; esac
      i=$((i + 1)); done
  done
}
if [ "${2:-}" = scene-args ]; then scene_args; exit 0; fi
: > "$D/summary.tsv"
# 1. every bug program under five builds
for src in programs/[01][0-9]-*.c; do
  case $src in *-fixed.c) continue;; esac
  p=$(basename "$src" .c)
  clang -O2 -g -o "$BIN/$p.clang" "$src" 2>/dev/null;                               run "$p.clang" "$BIN/$p.clang"
  gcc -O2 -g -o "$BIN/$p.gcc" "$src" 2>/dev/null;                                   run "$p.gcc" "$BIN/$p.gcc"
  clang -O2 -g -fstack-protector-strong -o "$BIN/$p.clang-ssp" "$src" 2>/dev/null;  run "$p.clang-ssp" "$BIN/$p.clang-ssp"
  clang -O2 -g -D_FORTIFY_SOURCE=2 -o "$BIN/$p.clang-fortify2" "$src" 2>/dev/null;  run "$p.clang-fortify2" "$BIN/$p.clang-fortify2"
  gcc -O2 -g -fsanitize=address -o "$BIN/$p.gcc-asan" "$src" 2>/dev/null;          run "$p.gcc-asan" "$BIN/$p.gcc-asan"
done
# gcc without FORTIFY, and the stale store of 02 under gcc
for p in 02-stack-overflow 03-off-by-one 08-intra-object; do
  gcc -O2 -g -U_FORTIFY_SOURCE -o "$BIN/$p.gcc-nofortify" "programs/$p.c" 2>/dev/null; run "$p.gcc-nofortify" "$BIN/$p.gcc-nofortify"
done
gcc -O2 -g -fno-tree-dse -o "$BIN/05.gcc-no-dse" programs/05-use-after-free.c; run "05-use-after-free.gcc-no-dse" "$BIN/05.gcc-no-dse"
# main of 05 under gcc, with and without dead-store elimination: the stale store of 1000000 is there only without it
for v in gcc gcc-no-dse; do
  objdump -d --no-show-raw-insn -M intel "$BIN/$( [ $v = gcc ] && echo 05-use-after-free.gcc || echo 05.gcc-no-dse )" \
    | awk '$2=="<main>:"{p=1;print;next} p&&/^[0-9a-f]+ </{exit} p' > "$O/05-use-after-free.$v.main.txt"
done
# and under gcc's ASan, where 05 also printed balance=0 with no report
objdump -d --no-show-raw-insn -M intel "$BIN/05-use-after-free.gcc-asan" \
  | awk '$2=="<main>:"{p=1;print;next} p&&/^[0-9a-f]+ </{exit} p' > "$O/05-use-after-free.gcc-asan.main.txt"
# 2. ASan's run-time options (clang's ASan, the recorded build)
clang -O2 -g -fsanitize=address -o "$BIN/07.asan" programs/07-use-after-return.c
ASAN_OPTIONS=detect_leaks=0:detect_stack_use_after_return=0 run "07-use-after-return.asan-no-uar" "$BIN/07.asan"
for p in 05-use-after-free 06-double-free; do
  clang -O2 -g -fsanitize=address -o "$BIN/$p.asan" "programs/$p.c"
  ASAN_OPTIONS=detect_leaks=0:quarantine_size_mb=0 run "$p.asan-no-quarantine" "$BIN/$p.asan"
done
clang -O2 -g -fsanitize=address,pointer-subtract -o "$BIN/04.asan-ps" programs/04-overflow-into-neighbour.c
ASAN_OPTIONS=detect_leaks=0:detect_invalid_pointer_pairs=1 run "04-overflow-into-neighbour.asan-pointer-pairs" "$BIN/04.asan-ps"
clang -O2 -g -fsanitize=address,pointer-subtract -o "$BIN/10.asan-ps" programs/10-overflow-between-locals.c
ASAN_OPTIONS=detect_leaks=0:detect_invalid_pointer_pairs=1 run "10-overflow-between-locals.asan-pointer-pairs" "$BIN/10.asan-ps"
# 3. variants
for v in 04-reversed 03-word24 usable-size; do
  clang -O2 -g -o "$BIN/$v" "$D/src/$v.c"; run "$v.clang" "$BIN/$v"
done
clang -O2 -g -fsanitize=address -o "$BIN/04-reversed.asan" "$D/src/04-reversed.c"; run "04-reversed.asan" "$BIN/04-reversed.asan"
clang -O2 -g -o "$BIN/04-gap" "$D/src/04-gap.c"
for i in 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31; do run "04-gap.a$i" "$BIN/04-gap" "$i"; done
clang -O2 -g -o "$BIN/double-free" "$D/src/double-free.c"
for v in 1 2 3; do run "double-free.$v" "$BIN/double-free" "$v"; done
scene_args
# 4. what the toolchains turn on by default
{ clang --version | head -1; gcc --version | head -1; ldd --version | head -1; uname -m
  echo "gcc -O2 predefines: $(gcc -O2 -dM -E - </dev/null | grep -o '_FORTIFY_SOURCE [0-9]')"
  echo "gcc -O2 enables: $(gcc -O2 -Q --help=common 2>/dev/null | grep -E 'fstack-protector-strong|fstack-clash-protection' | grep enabled | awk '{print $1}' | tr '\n' ' ')"
  echo "clang -O2 predefines _FORTIFY_SOURCE: $(clang -O2 -dM -E - </dev/null | grep -c _FORTIFY_SOURCE)"
  echo "clang -O2 stack protector flags: $(clang -O2 -### -c -x c /dev/null 2>&1 | grep -o 'stack-protector[^"]*' | tr '\n' ' ')"
  echo "ASan defaults: $(ASAN_OPTIONS=help=1 "$BIN/07.asan" 2>&1 | python3 -c 'import re,sys; t=sys.stdin.read(); print(" ".join(f"{k}={re.search(rf"\t{k}\n.*?Current Value: ([^)]*)\)", t, re.S).group(1)}" for k in ("detect_stack_use_after_return","quarantine_size_mb","redzone","replace_str","detect_invalid_pointer_pairs")))')"
} > "$D/env.txt"
