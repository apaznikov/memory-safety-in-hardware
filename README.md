# Memory safety in hardware

A short tutorial for students: four classic C memory errors (a heap overflow, a use after free, a double free and a
stack overflow), each with a fixed version, run on **Capstone**, a RISC-V extension that checks every memory access
in hardware. Each bug ends in a hardware exception that names the reason. The tutorial compares this with
AddressSanitizer and ends with exercises and an auto-grader.

**Read it at <https://apaznikov.github.io/memory-safety-in-hardware/>.**

Every output on the pages is copied from a recorded run: in QEMU (the Capstone emulator) and on a Capstone processor
built on an FPGA board, on 9 December 2026.

## Layout

| Path | Contents |
|---|---|
| `programs/` | The four buggy programs, their fixed versions, the ASan example `05-overflow-into-neighbour.c`, and the expected results (`expected.tsv`, `expected-qemu-only.tsv`). |
| `grader/grade.py` | The auto-grader (Python 3, no dependencies). |
| `runs/2026-12-09/` | The recorded runs (QEMU, the FPGA board, ASan), the boot script, the pre-registration, checksums of every image, and the compiler's IR and assembly for programs 01 and 04. |
| `site-src/` | The page sources and the generator. |
| `docs/` | The generated site, served by GitHub Pages. |

## Use

Grade a recorded run (Python 3 only):

```sh
python3 grader/grade.py runs/2026-12-09/qemu-twin.result-lines.txt programs/expected.tsv
python3 grader/grade.py runs/2026-12-09/board.result-lines.txt  programs/expected.tsv
```

Regenerate the site after editing `site-src/` or adding a run:

```sh
python3 site-src/build.py
```

Running the programs themselves needs the Capstone toolchain
([llvm-capstone](https://github.com/project-starch/llvm-capstone), public) and the Capstone QEMU model, which is not
yet public; see the "For instructors" page.

## Provenance

The tutorial was first developed in the Capstone LLVM repository. Its history was carried over here with the same
trees and messages; the commits map as follows (earlier hash → hash here):

| Capstone LLVM | here | change |
|---|---|---|
| `8c4b0d8f0fcc` | `9f0ed4ca6d9b` | programs, grader, pre-registered board boot |
| `eaa92e7ab755` | `c3d764875cb9` | the website, the ASan comparison, program 05 |
| `1e5cbc7febcd` | `8bcd202b0240` | kernel fault prefix shown as `capstone:` |
| `e38a902fcecf` | `1bbdb7abde68` | program 02 rebuilt, audit corrections |
| `5cd0acefbdd0` | `33560fbc8180` | the FPGA board run and the splice-tolerant grader |

Paths recorded inside the runs (ASan traces, the IR's module ids) still read `capstone/edu/memsafety/…`, the
directory the programs were compiled from.

---

This material was developed with the help of AI tools (Claude); we thank the School of Computing, NUS for enabling
access to them.
