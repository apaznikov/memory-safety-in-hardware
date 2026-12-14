# 2026-12-14: programs reformatted; x86-64 variants recorded

## The programs in LLVM style

`programs/*.c` and Exercise 3's over-read are now formatted by clang-format 18 with `BasedOnStyle: LLVM`
(`.clang-format` at the repository root): two-space indents, 80 columns, comments that do not fit moved onto their own
lines. Only whitespace, line breaks and comments changed; every string literal prints the same bytes.

The images that ran in QEMU and on the board were built from the previous layout and are not rebuilt. That the
reformatted sources compile to the same code was checked, not assumed:

- **Capstone.** Every program, old and new layout, compiled with the Capstone SDK driver (`capstone-cc -O2 -c`). For
  all 17, the disassembly and every section's bytes are identical. The same driver reproduces the recorded
  `compile-warnings.txt` byte for byte from the old layout, so it is the compiler the images were built with. A
  control that changes `malloc(16)` to `malloc(17)` is detected.
- **x86-64.** clang 18 at -O0, -O2 and -O2 with AddressSanitizer: 51 builds, identical disassembly and strings.

Two kinds of record carry source line numbers, so they were made again from the new layout:

- `runs/2026-12-10/asan-x86/` (ASan reports name `file.c:line:column`) and `x86-overread/*.asan.txt`. Apart from line
  numbers, the differences are randomised addresses and the binaries' build ids; every pc offset is unchanged.
  `x86-plain/` came out identical.
- `runs/2026-12-10/compile-warnings.txt`, from the same Capstone driver.

`runs/2026-12-10/x86-env.txt` now also names the C library (glibc 2.39) and the ASan options.

## Added records

- `runs/2026-12-10/disasm/09-main.capstone.txt`: `main` of the 09 image that ran (sha256 `b3af5df4…` in
  `SHA256SUMS.overlay`). The stale store is there: `li s1, 0x58` ('X'), the capability loaded from `saved`, then
  `sb s1, 0x0(a1)`. So "Capstone let 09 through" is about the hardware, not a store the compiler removed.
- `runs/2026-12-10/x86-overread/*.main.txt`: `main`'s disassembly for Exercise 3. With `volatile` the read is there
  (`movsx esi,BYTE PTR [rax+0x10]`); without it, it is gone. A list of calls cannot show that.
- `x86-variants/`: x86-64 only, nothing here ran on Capstone. The bug programs built the way a reader might build
  them instead (Ubuntu's gcc 13 with its defaults, clang with a stack protector, clang with `_FORTIFY_SOURCE=2`, gcc's
  ASan), ASan with its run-time options changed, and small variants that answer questions the pages raise: program 05
  with b allocated first, every index in the gap between a and b, program 06 with a 24-letter word, three double
  frees, and glibc's usable sizes. `summary.tsv` has one line per run, `out/` the full output, `env.txt` the toolchains'
  defaults.
