"""fault-insns.py LLVM_BIN IMAGE_DIR: for every fault in qemu.result-lines.txt, record the instructions around the
refused one (its image address = pc - code start + 0x10000), from the program's own image. Writes disasm/<p>.fault.txt."""
import re, subprocess, sys
from pathlib import Path
L, IMG = sys.argv[1], sys.argv[2]
run = Path(__file__).resolve().parent
log = (run / 'qemu.result-lines.txt').read_text()
for m in re.finditer(r'EDU_FAULT:(\S+): [^\n]*fault cause=\d+ pc=(0x[0-9a-f]+)[^\n]*code=(0x[0-9a-f]+)-', log):
    prog, pc, lo = m[1], int(m[2], 16), int(m[3], 16)
    a = pc - lo + 0x10000
    out = subprocess.check_output([L + '/llvm-objdump', '-d', '--no-show-raw-insn', '--triple=capstone64-unknown-elf',
                                   f'--start-address={hex(a - 16)}', f'--stop-address={hex(a + 12)}', f'{IMG}/{prog}.dom'], text=True)
    lines = [l for l in out.splitlines() if re.match(r'\s*[0-9a-f]+:', l) or re.match(r'[0-9a-f]+ <', l)]
    (run / 'disasm' / f'{prog}.fault.txt').write_text(f'refused instruction at {hex(a)}\n' + '\n'.join(lines) + '\n')
