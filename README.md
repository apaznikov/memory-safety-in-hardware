# Memory safety in hardware

An interactive tutorial for students. Ten short C programs: nine with one classic memory error each (heap and stack
overflows, an off-by-one, an overflow into a neighbouring object, use after free, double free, use after return, an
overflow inside a struct, an overflow between two local arrays) and one legal program that forges a pointer from an
integer, run on **Capstone**, a RISC-V extension in which every data pointer carries its own bounds, a pointer to a
heap object also carries a link to that object's lifetime, and the processor checks every access. The same programs
run on an ordinary x86-64 machine, with and without AddressSanitizer, so each bug can be compared across four machines.
Exercises come with a grader for boot logs that also runs in the browser.

**Read it at <https://apaznikov.github.io/memory-safety-in-hardware/>**, or in Russian at
<https://apaznikov.github.io/memory-safety-in-hardware/ru/> (English is the original). The first version is kept at
[/v1/](https://apaznikov.github.io/memory-safety-in-hardware/v1/) and as the git tag `v1`.

Every program output on the pages is copied from a recorded run, never typed: in QEMU (the Capstone emulator), on a
Capstone processor built on an FPGA board, and on x86-64. Numbers quoted in the prose were checked against those
records by hand.

## Layout

| Path | Contents |
|---|---|
| `programs/` | The bug programs and their fixed versions; `catalog.tsv` names and classifies them (09 is legal C, not a memory error). `expected.tsv` is run 1's table (kept for its records). Formatted by clang-format in LLVM style (`.clang-format`); the reformatting and the proof that it left the compiled code unchanged are in `runs/2026-12-14/README.md`. |
| `lab3/` | Lab 3's files: `build-image.sh` (the Linux image for QEMU), `run.sh` (builds, runs and grades programs in QEMU through `capstone-vm`), `edu-run.sh` (runs in the guest), the control program `smoke.c`, and the example `my-bug.c` with its table `my-bug.tsv`. |
| `grader/grade.py` | The grader (Python 3, no dependencies). Without a second argument it grades against `runs/2026-12-15/expected.tsv`. `test_parity.py` checks that the browser grader prints exactly the same. |
| `runs/2026-12-15/` | Run 3, which the site shows: the QEMU and FPGA result lines, the boot script, the pre-registration, image checksums, the functions each `main` calls, the x86-64 and ASan records (`x86-variants/` holds the other builds and run-time options), and the disassembly the pages quote. Its own `expected.tsv`. |
| `runs/2026-12-14/` | x86-64 variant builds under the old numbers, and the proof that reformatting the programs left the compiled code unchanged. |
| `runs/2026-12-10/` | Run 2 (old numbers): its QEMU and FPGA result lines and its own `expected.tsv`, and the ASan cost measurement the site shows (`asan-cost.tsv`; the benchmark ran once). |
| `runs/2026-12-09/` | Run 1 (programs 01-05, old numbers), the record behind version 1. |
| `bench/` | The ASan cost benchmark and its runner. |
| `site-src/` | The generator (`build.py`, `data.py`, `scenarios.py`), page sources (`pages/en/`, `pages/ru/`), widgets (`js/`), styles, fonts (SIL OFL, licences included), diagrams and interface strings (`i18n/en.json`, `i18n/ru.json`). |
| `docs/` | The generated site, served by GitHub Pages: English in `docs/`, Russian in `docs/ru/`. `docs/v1/` is version 1, unchanged. |
| `audit/` | The audit reports of each version. |

## Use

Grade a recorded run (Python 3 only):

```sh
python3 grader/grade.py runs/2026-12-15/qemu.result-lines.txt  runs/2026-12-15/expected.tsv
python3 grader/grade.py runs/2026-12-15/board.result-lines.txt runs/2026-12-15/expected.tsv
python3 grader/grade.py runs/2026-12-10/board.result-lines.txt runs/2026-12-10/expected.tsv     # run 2
python3 grader/grade.py runs/2026-12-09/qemu-twin.result-lines.txt programs/expected.tsv     # run 1
```

Regenerate the site (Python 3; the gates it runs need Playwright with Chromium, or `EMU_GATE_PYTHON` naming a Python
that has them):

```sh
python3 site-src/build.py              # English into docs/, Russian into docs/ru/
```

The build writes into `.docs-build/` (a copy of `docs/`), runs every gate on that copy, and only then puts it in place of
`docs/`; a build that fails leaves `docs/` exactly as it was and says so. It refuses to publish if a record is missing,
a directive does not resolve, the board and QEMU records disagree, any published file (read as bytes) holds a local
path, a user name or an unresolved directive, an internal link or anchor is broken (`link_check.py`), an anchor the site has published no longer
lands (`published_ids.json`), the in-browser emulator or the capability machine differs from its Python twin
(`emu_gate.py`, `machine_gate.py`), or a page states a program's outcome before the reader predicts it
(`predict_gate.py`, run on every language built). Every number the pages show is read from `runs/`; the widgets get
the same data in `docs/data.js`.

Tests (they need Playwright with Chromium):

```sh
python3 -m http.server -d docs 8765 &
python3 site-src/test_widgets.py      # drives every widget and compares it with the records
python3 site-src/test_widgets.py http://127.0.0.1:8765/ru     # the same on the Russian pages
python3 grader/test_parity.py         # the browser grader must print exactly what grade.py prints
```

The site works offline and from `file://` except for its fonts, which browsers only load over http. To serve it
locally: `python3 -m http.server -d docs`.

Adding a language: copy `site-src/pages/en/` and `site-src/i18n/en.json` to a new language code and translate them,
adding the `_build`, `_svg` and `_catalog` sections that `ru.json` has (the build names every missing string); then
run `build.py --lang en,<code>`. The pages go to `docs/<code>/`, and the language switcher in `build.py` (`LANGS`) gets
the new code. Program sources, outputs and logs are records and stay as recorded.

Running programs on Capstone yourself needs the Capstone toolchain
([llvm-capstone a6dc33b67d84](https://github.com/project-starch/llvm-capstone/tree/a6dc33b67d84)), its QEMU
([capstone-qemu ea57497908](https://github.com/project-starch/capstone-qemu/tree/ea57497908); this repository is being
opened, and until its link opens Lab 1's model is the fallback) and a Linux image
([caplifive-buildroot 8fd1ea1249a9](https://github.com/project-starch/caplifive-buildroot/tree/8fd1ea1249a9)). Lab 3 on
the site gives the build steps; `lab3/` holds the scripts, the control program, an example program and its table
(`TOP=/path/to/work bash lab3/run.sh my-bug` builds, runs and grades it). The recorded programs were compiled at
llvm-capstone 29027126 and ran on a later kernel and QEMU, so programs built this way are not the recorded images.

## Program numbers

Since run 3 (2026-12-15) the programs are numbered in the order the tutorial teaches them. Runs 1 and 2, the
[first version](https://apaznikov.github.io/memory-safety-in-hardware/v1/) and the tags up to `v2.1` use the old numbers:

| old | new | program |
|---|---|---|
| 01 | 01 | Heap buffer overflow |
| 04 | 02 | Stack buffer overflow |
| 06 | 03 | Off by one |
| 05 | 04 | Overflow into a neighbour |
| 02 | 05 | Use after free |
| 03 | 06 | Double free |
| 09 | 07 | Use after return |
| 07 | 08 | Overflow inside a struct |
| 08 | 09 | A pointer rebuilt from an integer |
| — | 10 | Overflow between local arrays (new) |

## Provenance

The tutorial was first developed in the Capstone LLVM repository. Its history was carried over here with the same
trees and messages; the commits map as follows (earlier hash → hash here):

| Capstone LLVM | here | change |
|---|---|---|
| `8c4b0d8f0fcc` | `9f0ed4ca6d9b` | programs, grader, pre-registered board boot |
| `eaa92e7ab755` | `c3d764875cb9` | the website, the ASan comparison, program 04 |
| `1e5cbc7febcd` | `8bcd202b0240` | kernel fault prefix shown as `capstone:` |
| `e38a902fcecf` | `1bbdb7abde68` | program 05 rebuilt, audit corrections |
| `5cd0acefbdd0` | `33560fbc8180` | the FPGA board run and the splice-tolerant grader |

Paths recorded inside run 1 (ASan traces, the IR's module ids) still read `capstone/edu/memsafety/…`, the directory
the programs were compiled from.

## Licence

Code under the MIT License; text, diagrams and recorded runs under CC BY 4.0; fonts under the SIL Open Font License;
see [LICENSE](LICENSE).

---

This material was developed with the help of AI tools (Claude); we thank the School of Computing, NUS for enabling
access to them.
