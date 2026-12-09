# Tutorial boot, 2026-12-09: QEMU twin (the prediction) and the board boot

## Images
- Built with the Line B campaign's trap SDK (`capstone-cc -O2`, sdk.json codegen `-DCAPSTONE_RUNTIME_TRAP=1`,
  clang llvm-c9). `SHA256SUMS` lists every image.
- The board image is `fw_payload.bin`, built with the Full trap-route kernel and keep-tags firmware by
  `trapk/fpga-final/make-payload.sh` from an overlay of `init` and the nine `.dom` files.
- The first payload (360501bd…) is withdrawn, and so is its twin: LLVM had removed `malloc`/`free` from
  `03-double-free` because the object was never used, so the program executed no free and "survived". Its main had
  no call to free. The program now keeps a second owner in a `volatile` pointer. Every image's main was re-checked for
  its calls.

## QEMU twin (qemu-crv 3a9fc39167, the same Image)
`qemu-twin.result-lines.txt`. `grader/grade.py` reads ALL PASS (8 programs).
Grader controls, run the same day:
- the withdrawn twin gives FAIL for 03 (survived);
- a log with EDU_READY removed gives FAIL;
- a log with the wrong cause gives FAIL;
- a log with control 0 gives VOID.

## Board prediction (binding)
Board 1, seal b42c8c644 (read back by name before the boot), payload fa37ae38….
- The control smoke.dom reads rc 7; otherwise the boot is VOID.
- The four fixed programs read rc 0 with no fault line.
- The bugs read rc 139 with one `sublet: fault` line each: 01 cause 28, 02 cause 25, 03 cause 25, 04 cause 28.
- The twin's pc and address values are informational, not binding.

## Amendment, 14:30 local: program 02 rebuilt; the payload changed to c9d0862f…
- **RETRACTION.** "Every image's main was re-checked for its calls" (above) was not true as a check. It counted
  `jalr` instructions without resolving their targets. An independent audit resolved the targets and found that LLVM
  had also elided program 02's second `malloc`: the "new object" never existed, and `02-use-after-free-fixed` made no
  heap calls at all. `main-calls.txt` now lists every image's resolved call targets.
- Program 02 and its fixed version keep their pointers in `volatile` variables. Twin 4 (this payload): ALL PASS. The
  READY line shows that the new object got the same address as the freed one, and the stale write is refused with
  cause 25.
- **Board prediction (binding, superseding the one above):** payload c9d0862f…, the same rows as above;
  `qemu-twin.result-lines.txt` is now twin 4. The earlier payloads (360501bd…, fa37ae38…) never booted.
- Program 05 and its boot script are QEMU only (`SHA256SUMS.qemu-only`, graded with `programs/expected-qemu-only.tsv`).
