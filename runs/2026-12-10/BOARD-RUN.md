# Board boot, 2026-12-10 (run 2): AS PREDICTED

- **Board:** board 1, booking 2161. Booted 18:43:32Z (2026-12-09 UTC); the run ended on 180 s of console silence at
  18:52:19Z after `EDU_DONE`. No flash. Run by the board lane.
- **Bitstream:** read back by name before and after as `…_b42c8c644.bit`, the same Full seal as run 1. The console
  exposes no sha256, so the check is by name.
- **Payload:** `fw_payload.bin` 4afc2c7a…, as pre-registered in `SHA256SUMS.payload`.
- **Capture:** this boot's segment only, from `Run /init` to `EDU_DONE` (UART lines 139–237 of the 14,836-character
  capture, CRs removed): `board.result-lines.txt`.
- **Grades:**
  - The board lane's grader: AS PREDICTED. Control 7; 17 of 17 programs; EDU_DONE. No repeat was needed.
  - `grader/grade.py`: ALL PASS (17 programs), `grade-board.txt`.
  - Negative control: the same capture with the `EDU_SURVIVED:07` line removed reads 1 FAIL (exit 1).
- **Against the QEMU twin:** cause, pc and address are identical for all seven trapping programs (01 28, 02 25, 03 25,
  04 28, 05 28, 06 28, 08 24). 07 and 09 survive on both, as predicted; the eight fixed programs exit 0 on both.
