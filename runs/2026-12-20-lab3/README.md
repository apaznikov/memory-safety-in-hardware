# Run of 20 Dec 2026: every course program on the Lab 3 route

What Lab 3 tells a reader to do, done once on this course's machine: all 19 programs of
`runs/2026-12-15/expected.tsv` (ten programs and nine fixed versions), each rebuilt from `programs/` with the
virtual SDK and run in one QEMU boot through `capstone-vm`, then graded against its recorded row with
`grader/grade.py`.

- Toolchain and runtime: llvm-capstone a6dc33b67d84 (the commits it pins for QEMU ea57497908, caplifive-buildroot
  8fd1ea12 and the rest; Lab 3 lists them). The compiler binary was built from e1b83c86ea6e, whose llvm/, clang/
  and lld/ are identical to a6dc33b67d84's. QEMU ran with `--cpu-prop x-capstone-test-csrs=true`; the guest script
  sets `CAPSTONE_EXEC_DIAGNOSTICS=1`. The script is `lab3/run.sh` and `lab3/edu-run.sh` of this repository.
- One VM, taken through capstone-vm's own lock; `capstone-vm status` read `stopped` afterwards.
- Files: `NAME.log` is each program's console (EDU_ markers, the launcher's `capstone-exec: domain fault …` line
  when the program is refused, its exit status); `NAME.grade` is grade.py's output against that program's row;
  `qemu.log` is QEMU's own `[CAPSTONE]` lines for the refused accesses; `run.txt` is the script's output
  (compiler warnings, the calls listed in each `main`, the grades).
- Result: 19 of 19 PASS. 01, 02, 03, 04 and 10 refused with cause 28, 05 and 06 with cause 25, 09 with cause 24
  (each exit status 139); 07 and 08 ran to the end (exit 0), as recorded; every fixed version ran to the end.
  Against run 3's QEMU record the refused accesses have the same bounds widths and the same addresses relative to
  the base. The instruction encodings match where QEMU prints one: the out-of-bounds lines of 01, 02, 03, 04 and 10.
  The image offsets differ (01: 0xd8d4 here, 0x1a44 in run 3), because these images come from a different SDK and
  route. (Corrected 2026-12-28; see below.)
- Not recorded here: the images themselves (rebuild them with `lab3/run.sh`).

## Correction, 2026-12-28

This README first said that the refused accesses "have the same instruction encodings" as run 3's. That was wrong for
part of the set. QEMU prints an encoding (`insn = …`) only on its out-of-bounds lines, and those match (01, 02, 03, 04,
10). The lines for 05 and 06 (a revoked capability) and 09 (a value without a capability) print no encoding, and for
06 and 09 the base register differs, so those instructions are not the same: 06 uses `rs1 = x18` here and `rs1 = x11`
in run 3 (`runs/2026-12-15/qemu.result-lines.txt`), and 09 uses `rs1 = x18` here and `rs1 = x19` in run 3. The cause,
the bounds widths, the addresses relative to the base and every grade are unchanged; only the sentence was wrong.
