# Run 4: pre-registration (Exercise 3's over-read on Capstone)

Committed before the FPGA boot. The prediction is the QEMU run of the same payload (`qemu.result-lines.txt`).

## Why

Exercise 3's program reads one byte past a 16-byte heap buffer (`c = p[16]`). It had run only on x86-64
(`runs/2026-12-15/x86-overread`), so the tutorial's claim that a load is checked against the bounds just like a store
rested on reasoning: no recorded program read out of bounds on Capstone. This boot records it.

## What runs

- One boot, in QEMU and on the board: the control `smoke.dom` (the same file as runs 2 and 3), then `11-over-read`, built
  from `runs/2026-12-15/x86-overread/overread-volatile.c` with the Capstone SDK that built runs 2 and 3 (`capstone-cc -O2`).
  Checksums: `SHA256SUMS.overlay`; the board payload: `SHA256SUMS.payload` (`fw_payload.bin` b9753042…).
- In the image (`disasm/11-main.capstone.txt`) the read is `lb a1, 0x10(a0)` at 0x11a4c, through the capability malloc
  returned; `main` calls malloc, memset, puts, fflush, printf and free (`main-calls.txt`).
- Board: the bitstream is read back by name before and after (runs 2 and 3: `…_b42c8c644.bit`); no reflash.

## Prediction

`expected.tsv`: control 7; `11-over-read` exit status 139, cause 28, at pc offset 0x1a4c (image address 0x11a4c, the
`lb`), address = the buffer's base + 16, the first byte past its bounds. The QEMU run reads exactly that
(`grade-qemu.txt`: ALL PASS, 1 program).

## Reading

The board run reads AS PREDICTED if `grader/grade.py runs/2026-12-15-overread/board.result-lines.txt
runs/2026-12-15-overread/expected.tsv` prints ALL PASS and the fault's cause, pc offset and address equal QEMU's. Only
this boot's segment of the console is read.
