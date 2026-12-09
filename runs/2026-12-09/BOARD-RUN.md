# Board boot, 2026-12-09: AS PREDICTED

- **Board:** board 1, booking 2130, 06:48:39Z to 06:57:17Z, no flash. Run by the board lane.
- **Bitstream:** read back by name before (06:48:40Z) and after (06:57:17Z) as `…_b42c8c644.bit`, the Line B Full seal.
  The console exposes no sha256, so the check is by name.
- **Payload:** `fw_payload.bin` c9d0862f… (`SHA256SUMS`).
- **Capture:** this boot's segment only, UART lines 139–190 (sha16 9b039a31c211bcfa, CRs removed here):
  `board.result-lines.txt`.
- **Grades:**
  - The board lane's grader: AS PREDICTED. Control 7; 8 of 8; EDU_DONE.
  - `grader/grade.py`: ALL PASS (`grade-board.txt`).
  - Causes and fault pc/address are identical to the QEMU twin's: 01 28, 02 25, 03 25, 04 28.
- **Grader fix, from this capture:** the board console prints the kernel's fault line in the middle of the
  program's `EDU_READY` line, which QEMU never does. The first `grade.py` read 01, 02 and 04 as FAIL (ready=False) on
  correct data. `unsplice()` now drops kernel lines that start mid-line, except inside the script's own `EDU_FAULT`
  record. `grader-controls-board.txt` lists the negative controls on doctored copies of this capture: READY removed,
  wrong cause, survived, and a void control. Each still reads FAIL or VOID.
