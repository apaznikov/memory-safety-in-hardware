#!/bin/sh
# Record the disassembly the tutorial quotes. Run from the repository root:
#   sh runs/2026-12-10/disasm.sh <capstone-llvm-bin-dir> <dir with the .dom images> <dir with the x86 binaries>
# Writes runs/2026-12-10/disasm/: main of program 01 on all three machines (for the hot-loop comparison), and for
# every Capstone image its program headers (the link address) and its symbol table.
set -eu
L=${1:?llvm bin dir}; IMG=${2:?image dir}; X=${3:?x86 binary dir}; O=runs/2026-12-10/disasm
mkdir -p "$O"
fn() { awk -v f="<$2>:" '$2==f {p=1; print; next} p && /^[0-9a-f]+ <[^.]/ {exit} p' "$1"; }
"$L/llvm-objdump" -d --no-show-raw-insn --triple=capstone64-unknown-elf "$IMG/01-heap-overflow.dom" > "$O/.all"
fn "$O/.all" main > "$O/01-main.capstone.txt"
objdump -d --no-show-raw-insn -M intel "$X/01-heap-overflow.plain" > "$O/.all"; fn "$O/.all" main > "$O/01-main.x86.txt"
objdump -d --no-show-raw-insn -M intel "$X/01-heap-overflow.asan" > "$O/.all"; fn "$O/.all" main > "$O/01-main.asan.txt"
objdump -d --no-show-raw-insn -M intel "$X/04-stack-overflow.plain" > "$O/.all"; fn "$O/.all" main > "$O/04-main.x86.txt"
"$L/llvm-objdump" -d --no-show-raw-insn --triple=capstone64-unknown-elf "$IMG/07-intra-object.dom" > "$O/.all"
fn "$O/.all" main > "$O/07-main.capstone.txt"
"$L/llvm-objdump" -d --no-show-raw-insn --triple=capstone64-unknown-elf "$IMG/03-double-free.dom" > "$O/.all"
fn "$O/.all" __libc_free | head -9 > "$O/03-libc_free-start.capstone.txt"
fn "$O/.all" free > "$O/03-free.capstone.txt"
"$L/llvm-objdump" -d --no-show-raw-insn --triple=capstone64-unknown-elf "$IMG/09-use-after-return.dom" > "$O/.all"
fn "$O/.all" remember > "$O/09-remember.capstone.txt"
fn "$O/.all" main > "$O/09-main.capstone.txt"   # the stale store through saved: sb s1 with s1 = 0x58, 'X'
rm -f "$O/.all"
# the instructions around each recorded fault, for the decoder
python3 runs/2026-12-10/fault-insns.py "$L" "$IMG"
for f in "$IMG"/*.dom; do
  p=$(basename "$f" .dom)
  { "$L/llvm-readelf" -l "$f" | grep -E 'LOAD|Entry'; "$L/llvm-nm" -n "$f" | grep -E ' [Tt] '; } > "$O/$p.symbols.txt"
done
