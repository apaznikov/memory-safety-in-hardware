#!/bin/sh
# Build every program for x86-64 twice (plain, and with AddressSanitizer), run each once, and record its output and
# exit status. Run from the repository root: sh runs/2026-12-10/x86.sh <scratch-dir>
# Process ids and absolute paths in the reports are replaced, so the records do not depend on the machine.
set -u
OUT=runs/2026-12-10; BIN=${1:?scratch dir for the binaries}
mkdir -p "$OUT/x86-plain" "$OUT/asan-x86" "$BIN"
for src in programs/*.c; do
  p=$(basename "$src" .c)
  for mode in plain asan; do
    if [ $mode = plain ]; then flags=""; dir=x86-plain; else flags="-fsanitize=address"; dir=asan-x86; fi
    clang -O2 -g $flags -o "$BIN/$p.$mode" "$src" 2> "$BIN/$p.$mode.cc"
    { ASAN_OPTIONS=detect_leaks=0 "$BIN/$p.$mode" 2>&1; echo "EXIT_STATUS:$?"; } \
      | sed -e 's/==[0-9][0-9]*==/==PID==/g' -e "s#$(pwd)/##g" -e "s#$BIN/##g" > "$OUT/$dir/$p.txt"
  done
done
{ clang --version | head -1; ldd --version | head -1; uname -m; echo "ASAN_OPTIONS=detect_leaks=0, every other option at its default"; } > "$OUT/x86-env.txt"
