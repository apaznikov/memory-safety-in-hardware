#!/bin/sh
# Build bench/asan-cost.c with and without AddressSanitizer and run each build 15 times, alternating, on one CPU.
# Usage from the repository root: sh bench/run.sh <scratch-dir> <cpu>    Output: runs/2026-12-10/asan-cost.tsv
set -eu
BIN=${1:?scratch dir}; CPU=${2:?cpu}; OUT=runs/2026-12-10/asan-cost.tsv
mkdir -p "$BIN"
clang -O2 -o "$BIN/plain" bench/asan-cost.c
clang -O2 -fsanitize=address -o "$BIN/asan" bench/asan-cost.c
printf 'run\tbuild\tloop\tns_per_element\n' > "$OUT"
for r in $(seq 1 15); do
  for build in plain asan; do
    ASAN_OPTIONS=detect_leaks=0 taskset -c "$CPU" "$BIN/$build" | awk -v r=$r -v b=$build '/ns_per_element/ {split($2,v,"="); print r "\t" b "\t" $1 "\t" v[2]}' >> "$OUT"
  done
done
{ clang --version | head -1; lscpu | grep -m1 'Model name' | sed 's/  */ /g'; echo "cpu pinned: one core"; } > runs/2026-12-10/asan-cost-env.txt
