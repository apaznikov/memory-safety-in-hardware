# Run 2: pre-registration

Committed before the FPGA boot. The prediction is the QEMU run of the same files (`qemu.result-lines.txt`).

## What runs

- One boot of the same Linux image in QEMU and on the board, with an initramfs overlay of `init` (this directory),
  the control program `smoke.dom` and 17 program images. Checksums: `SHA256SUMS.overlay`; the board payload:
  `SHA256SUMS.payload`.
- Order: the control (must exit 7), the eight fixed programs, then the nine bug programs. Program 08 (an untagged
  dereference, a fault class not yet run on this kernel on silicon) runs last, so if it stops the boot nothing else is
  lost.
- Programs: compiled with the Capstone SDK at `-O2`; the functions each `main` calls are resolved in `main-calls.txt`.
  06 and 07 read their source string through a `volatile` pointer: built from a constant, both lost their `strcpy` call.
- Board: the bitstream is read back by name before and after the boot; no reflash.

## Prediction

| # | program (as printed in EDU_EXIT) | exit status | cause | outcome |
|---|---|---|---|---|
| 0 | control-smoke | 7 | - | control |
| 1 | 01-heap-overflow-fixed | 0 | - | completes |
| 2 | 02-use-after-free-fixed | 0 | - | completes |
| 3 | 03-double-free-fixed | 0 | - | completes |
| 4 | 04-stack-overflow-fixed | 0 | - | completes |
| 5 | 06-off-by-one-fixed | 0 | - | completes |
| 6 | 07-intra-object-fixed | 0 | - | completes |
| 7 | 08-forged-pointer-fixed | 0 | - | completes |
| 8 | 09-use-after-return-fixed | 0 | - | completes |
| 9 | 01-heap-overflow | 139 | 28 | caught |
| 10 | 02-use-after-free | 139 | 25 | caught |
| 11 | 03-double-free | 139 | 25 | caught |
| 12 | 04-stack-overflow | 139 | 28 | caught |
| 13 | 05-overflow-into-neighbour | 139 | 28 | caught |
| 14 | 06-off-by-one | 139 | 28 | caught |
| 15 | 07-intra-object | 0 | - | survives |
| 16 | 09-use-after-return | 0 | - | survives |
| 17 | 08-forged-pointer | 139 | 24 | caught |

Two bug programs are predicted to SURVIVE (exit 0, no fault, they print EDU_SURVIVED): 07-intra-object and
09-use-after-return. They are documented limitations, not failures. In QEMU, every fault's pc, address and bounds
are in `qemu.result-lines.txt`; programs 01-05 reproduce run 1 exactly (same pc and address).

## Reading

- The board run reads AS PREDICTED if every row's exit status and cause equal the table, the control returns 7 and
  `EDU_DONE` is printed. `grader/grade.py runs/2026-12-10/board.result-lines.txt runs/2026-12-10/expected.tsv` must print ALL
  PASS; an independent table grader is the second reading.
- Only this boot's segment of the console is read (the console replays the previous boot on connect).
- If program 08 does not return, the boot reads as a miss for 08 only, up to that point.
