# Run 3: pre-registration

Committed before the FPGA boot. The prediction is the QEMU run of the same payload (`qemu.result-lines.txt`).

## Why a third run

- **The programs are numbered in the order the tutorial teaches them.** Run 2 numbered them in the order they were
  written, so Chapter 1 read 01, 04, 06, 05, … The renumbering changes each program's name, which is printed in its
  `EDU_` lines and compiled into its image, so every image is new.

  | run 2 | run 3 |
  |---|---|
  | 01-heap-overflow | 01-heap-overflow |
  | 04-stack-overflow | 02-stack-overflow |
  | 06-off-by-one | 03-off-by-one |
  | 05-overflow-into-neighbour | 04-overflow-into-neighbour |
  | 02-use-after-free | 05-use-after-free |
  | 03-double-free | 06-double-free |
  | 09-use-after-return | 07-use-after-return |
  | 07-intra-object | 08-intra-object |
  | 08-forged-pointer | 09-forged-pointer |
  | (new) | 10-overflow-between-locals |

  The sources are the run 2 sources with the name and the number in the header comment changed (and run 2's sources
  were shown to compile to run 2's images byte for byte, `runs/2026-12-14/README.md`).
- **Program 10 is new.** It answers the question Chapter 2 leaves open: is a local array narrowed even when its
  address never leaves its function? It is program 04's jump from one buffer into the next, on the stack: two local
  arrays, `a[distance] = 'X'` with `distance` the gap from `a` to `b` read through a `volatile`, so the index is not a
  constant the compiler could fold. In the image (`disasm/10-main.capstone.txt`) both arrays get a capability narrowed
  to their 16 bytes (`shrink`), `main` calls only `printf`, `fflush` and `printf` (`main-calls.txt`), so neither
  array's address reaches any function, and the store is `cincoffset a0, s3, a0; sb a1, 0x0(a0)` through `a`'s
  narrowed capability at image address 0x11a68.

## What runs

- One boot of one Linux image in QEMU and on the board, with an initramfs overlay of `init` (this directory), the
  control program `smoke.dom` (the same file as run 2's) and 19 program images. Checksums: `SHA256SUMS.overlay`; the
  board payload: `SHA256SUMS.payload` (`fw_payload.bin` 66357587…).
- Programs: compiled with the Capstone SDK that built run 2 (`capstone-cc -O2`, the driver that reproduces run 2's
  images from run 2's sources byte for byte).
- Order: the control (must exit 7), the nine fixed programs, the nine bug programs that ran in run 2, then program 10,
  new, last: if it stops the boot, nothing else is lost.
- Board: the bitstream is read back by name before and after the boot (run 2: `…_b42c8c644.bit`); no reflash.

## Prediction

`expected.tsv`, from the QEMU run (`grade-qemu.txt`: ALL PASS, 19 programs).

| program | exit status | cause | outcome |
|---|---|---|---|
| control-smoke | 7 | - | control |
| nine `-fixed` programs | 0 | - | complete |
| 01, 02, 03, 04 | 139 | 28 | caught (out of bounds) |
| 05, 06 | 139 | 25 | caught (revoked) |
| 07, 08 | 0 | - | survive (documented limitations) |
| 09 | 139 | 24 | caught (not a capability) |
| 10 | 139 | 28 | caught, at image address 0x11a68 (pc offset 0x1a68), address 0x3ff7effca0 |

In QEMU, every program that ran in run 2 ended exactly as there under its new name: the same exit status, cause, pc
and address, for all 17.

## Reading

- The board run reads AS PREDICTED if every row's exit status and cause equal `expected.tsv`, the control returns 7
  and `EDU_DONE` is printed: `grader/grade.py runs/2026-12-15/board.result-lines.txt runs/2026-12-15/expected.tsv`
  prints ALL PASS. The site's build also requires every fault's cause, pc offset and address to equal QEMU's.
- Only this boot's segment of the console is read (the console replays the previous boot on connect).
- If program 10 does not return, the boot reads as a miss for 10 only; everything before it stands. `grade.py` cannot
  read that case: without `EDU_DONE` it prints VOID (exit 2). The 18 programs before it are then read from their
  `EDU_EXIT` and `EDU_FAULT` lines against `expected.tsv`, by the board lane's grader (which reports it as MISS 18/19,
  EDU_DONE not seen) and by hand. (Added before the boot, after the board lane pointed out the gap.)
