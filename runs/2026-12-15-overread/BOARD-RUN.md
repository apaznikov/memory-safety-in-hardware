# Board boot, 2026-12-15 (run 4): AS PREDICTED

- **Board:** board 1, booking 2405. Booked 01:37:46Z, unbooked 01:46:27Z (09:37–09:46 Singapore time). The run ended on
  180 s of console silence at 01:46:23Z after `EDU_DONE`. No flash. Run by the board lane.
- **Bitstream:** read back by name before and after as `…_b42c8c644.bit`, as in runs 2 and 3.
- **Payload:** `fw_payload.bin` b9753042…, as pre-registered in `SHA256SUMS.payload`.
- **Capture:** this boot's segment, from `Run /init` to `EDU_DONE` (sha256 58a15144…): `board.result-lines.txt`. The
  kernel's fault line is spliced into the program's `EDU_READY` line, as on every board run, and repeated in the
  script's `EDU_FAULT` line.
- **Grades:** `grader/grade.py` ALL PASS (1 program), `grade-board.txt`; the board lane's grader AS PREDICTED. Negative
  control: the capture without its `EDU_EXIT` line reads FAIL (exit 1).
- **Against the QEMU twin:** identical: cause 28, pc 0x3ff7fe1a4c (offset 0x1a4c, the `lb a1, 0x10(a0)` in main),
  address 0x3ff7fdb050, the buffer's base + 16. A load out of bounds is refused like a store.
