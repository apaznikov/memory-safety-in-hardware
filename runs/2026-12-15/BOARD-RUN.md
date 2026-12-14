# Board boot, 2026-12-15 (run 3): AS PREDICTED

- **Board:** board 1, booking 2404. Booked 17:08:55Z, unbooked 17:17:55Z (2026-12-14 UTC; 2026-12-15 01:08–01:17
  Singapore time). The run ended on 180 s of console silence at 17:17:51Z after `EDU_DONE`. No flash. Run by the board
  lane.
- **Bitstream:** read back by name before (17:08:56Z) and after (17:17:54Z) as `…_b42c8c644.bit`, the same Full seal
  as runs 1 and 2. The console exposes no sha256, so the check is by name.
- **Payload:** `fw_payload.bin` 66357587…, as pre-registered in `SHA256SUMS.payload`.
- **Capture:** this boot's segment only, from `Run /init` to `EDU_DONE` (UART lines 139–248 of 250, CRs removed,
  sha256 200ff664…): `board.result-lines.txt`.
- **Grades:**
  - `grader/grade.py`: ALL PASS (19 programs), `grade-board.txt`.
  - The board lane's grader: AS PREDICTED, 19 of 19, control 7, EDU_DONE seen. No repeat was needed.
  - Negative control: the same capture with the `EDU_SURVIVED:08` line removed reads 1 FAIL (exit 1).
- **Against the QEMU twin:** exit status, cause, pc offset and address are identical for all 19 programs and the
  control. Program 10, new in this run, was refused with cause 28 at pc offset 0x1a68 (image address 0x11a68, the
  store `sb a1, 0x0(a0)` through `a`'s narrowed capability), address 0x3ff7effca0, as pre-registered.
- **Against run 2:** the 17 renamed programs fault at the same pc and address as under their old names.
