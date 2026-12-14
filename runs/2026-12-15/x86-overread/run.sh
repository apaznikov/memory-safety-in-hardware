#!/bin/sh
# Build Exercise 3's over-read with and without volatile, plain and with ASan, and record each run, main's calls and
# main's disassembly.
# From the repository root: sh runs/2026-12-15/x86-overread/run.sh <scratch-dir>
set -u
D=runs/2026-12-15/x86-overread; BIN=${1:?scratch dir}; mkdir -p "$BIN"
for v in plain volatile; do for mode in plain asan; do
  f=""; [ $mode = asan ] && f="-fsanitize=address"
  clang -O2 -g $f -o "$BIN/$v.$mode" "$D/overread-$v.c"
  { ASAN_OPTIONS=detect_leaks=0 "$BIN/$v.$mode" 2>&1; echo "EXIT_STATUS:$?"; } | sed -e 's/==[0-9][0-9]*==/==PID==/g' -e "s#$(pwd)/##g" -e "s#$BIN/##g" | head -8 > "$D/$v.$mode.txt"
  objdump -d --no-show-raw-insn "$BIN/$v.$mode" | awk '$2=="<main>:"{p=1;next} p&&/^[0-9a-f]+ </{exit} p' | grep -o 'call.*<[^>]*>' | sed 's/.*<\(.*\)>/\1/' | tr '\n' ' ' | sed 's/^/main calls: /' > "$D/$v.$mode.calls.txt"
  # main itself: a call list cannot show that the read was kept, the load in the disassembly can
  objdump -d --no-show-raw-insn -M intel "$BIN/$v.$mode" | awk '$2=="<main>:"{p=1;print;next} p&&/^[0-9a-f]+ </{exit} p' > "$D/$v.$mode.main.txt"
done; done
