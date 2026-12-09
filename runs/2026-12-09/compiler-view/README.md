# Compiler views of programs 01 and 04

- `*.s`: `capstone-cc -O2 -S` with the campaign's trap SDK. Its `main` matches the shipped `.dom` instruction for
  instruction (checked by disassembly).
- `*.ll`: the SDK driver refuses `-emit-llvm`. The IR was produced by calling the SDK's clang (llvm-c9) directly:
  `clang -target capstone64-unknown-elf -O2 -S -emit-llvm -nostdinc -isystem <musl include dirs> -DCAPSTONE_RUNTIME_TRAP=1`.
  This omits the SDK's codegen flags (`-capstone-gp-free`, `-capstone-image-gp`, `+f`, `+d`, lp64). The lines quoted
  on the site (`ptr addrspace(200)` pointers, the malloc call and the store) do not depend on those flags.
