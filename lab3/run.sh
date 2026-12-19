#!/usr/bin/env bash
# run.sh PROGRAM...: Lab 3's last steps in one script (the course's Lab 3 page, "Run your own program"). It builds the
# launcher and the kernel module against the Linux image's kernel tree, copies this folder's files and the programs into
# the share directory (the guest's /mnt/host), builds each PROGRAM.c with capstone-cc, lists the calls in main, boots one
# Capstone VM, runs each program through edu-run.sh, stops the VM, and grades each log against PROGRAM.tsv.
#   TOP=/path/to/work bash lab3/run.sh my-bug 01-heap-overflow
# PROGRAM.c and PROGRAM.tsv are taken from this folder, or from programs/ and runs/2026-12-15/ for a course program
# (whose one-row table this script writes). TOP holds llvm-capstone, caplifive-buildroot, llvm-build, vsdk, vm-tools.
set -u
TOP=${TOP:?set TOP to your work directory}
COURSE=$(cd "$(dirname "$0")/.." && pwd)            # this repository
SHARE=${SHARE:-$TOP/share}                          # mounted in the guest at /mnt/host
STATE=${STATE:-/tmp/capstone-lab3}                  # the VM's state; keep the path short (its sockets live here)
VM="$TOP/vm-tools/bin/capstone-vm --state $STATE"
IMAGES=$TOP/caplifive-buildroot/build-qemu/images
CC=$TOP/vsdk/sdk/capstone-cc
LLVM_BIN=$TOP/llvm-build/bin
[ $# -gt 0 ] || { echo "usage: TOP=... bash lab3/run.sh PROGRAM..."; exit 2; }

# the launcher and the module, against the kernel tree and cross-compiler of the Linux image
cd "$TOP/llvm-capstone"
KERNEL_BUILD=$TOP/caplifive-buildroot/build-qemu/build/linux-custom \
CROSS_COMPILE=$TOP/caplifive-buildroot/build-qemu/host/bin/riscv64-buildroot-linux-gnu- \
CAPSTONE_BUILD_JOBS=${JOBS:-12} bash capstone/runtime/virtual/build-adapter.sh "$TOP/adapter" > "$TOP/adapter.log" 2>&1 \
  || { echo "build-adapter failed: see $TOP/adapter.log"; exit 1; }

# the control, the run script, the programs and their tables
mkdir -p "$SHARE" && cd "$SHARE" || exit 1
cp "$COURSE/lab3/smoke.c" "$COURSE/lab3/edu-run.sh" .
H='program\texpected_rc\texpected_cause\texpected_outcome\tmeaning\n'
for p in "$@"; do
  if [ -f "$COURSE/lab3/$p.c" ]; then cp "$COURSE/lab3/$p.c" .; else cp "$COURSE/programs/$p.c" . || exit 1; fi
  if [ -f "$COURSE/lab3/$p.tsv" ]; then cp "$COURSE/lab3/$p.tsv" .
  else   # a course program: its row of the recorded table
    { printf "$H"; grep -P "^$p\t" "$COURSE/runs/2026-12-15/expected.tsv"; } > "$p.tsv"
  fi
done
for p in smoke "$@"; do "$CC" -O2 -o "$p.dom" "$p.c" || exit 1; done
for p in "$@"; do
  python3 "$COURSE/runs/2026-12-15/main-calls.py" "$LLVM_BIN" "$p.dom"
  "$LLVM_BIN/llvm-objdump" -d --triple=capstone64-unknown-elf "$p.dom" > "$p.dis"   # find the faulty load or store here
done

# boot (waiting while another Capstone VM holds the host's lock), run, stop
until $VM up --qemu "$TOP/llvm-capstone/capstone/capstone-qemu/build/qemu-system-riscv64" \
       --kernel "$IMAGES/Image" --firmware "$IMAGES/fw_jump.elf" --rootfs "$IMAGES/rootfs.ext2" --share "$SHARE" \
       --launcher "$TOP/adapter/capstone-vexec" --module "$TOP/adapter/module/capstone_vm.ko" \
       --cpu-prop x-capstone-test-csrs=true > up.log 2>&1; do
  grep -q "Another Capstone VM owns" up.log || { cat up.log; exit 1; }
  sleep 30
done
cat up.log
trap '$VM down' EXIT
for p in "$@"; do $VM exec sh /mnt/host/edu-run.sh "$p" > "$p.log" 2>&1; done
$VM down
trap - EXIT

# grade each log against its table; the grade is printed and also kept as PROGRAM.grade next to the log
for p in "$@"; do
  echo "== $p.log, $p.tsv"; python3 "$COURSE/grader/grade.py" "$p.log" "$p.tsv" > "$p.grade"; rc=$?
  cat "$p.grade"; echo "grade rc=$rc"
done
